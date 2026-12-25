import { z } from 'zod';
import { guarded } from '../breaker';
import { env } from '../env';

/** text: labels and choices. writing: prose people will read. vision: photos. */
export type AiKind = 'text' | 'writing' | 'vision';
export interface AiTask<I, O> {
  name: string;
  kind: AiKind;
  schema: z.ZodType<O>;
  prompt(input: I): { system: string; user: string; images?: string[] };
  /** Deterministic answer used without a model. */
  fallback(input: I): O | Promise<O>;
  maxTokens?: number;
  /** Extra check against the input, for example that no number was made up. Throwing counts as a bad answer. */
  check?(input: I, output: O): void;
}
export class BadOutput extends Error {}
export interface AiResult<O> { data: O; provider: 'ollama' | 'fallback'; model: string; latencyMs: number; fallbackUsed: boolean; error?: string; }
export interface AiOptions { provider?: 'auto' | 'ollama' | 'fallback'; ollamaUrl?: string; textModel?: string; visionModel?: string; writingModel?: string; timeoutMs?: number; }

export interface AIProvider {
  readonly name: 'ollama' | 'fallback';
  modelFor(kind: AiKind): string;
  run<I, O>(task: AiTask<I, O>, input: I): Promise<O>;
}

export class OllamaProvider implements AIProvider {
  readonly name = 'ollama' as const;
  constructor(private o: AiOptions = {}) {}
  private get url() { return this.o.ollamaUrl ?? env.ollamaUrl; }
  modelFor(kind: AiKind) {
    return kind === 'text' ? this.o.textModel ?? env.textModel : kind === 'writing' ? this.o.writingModel ?? env.writingModel : this.o.visionModel ?? env.visionModel;
  }
  async run<I, O>(task: AiTask<I, O>, input: I): Promise<O> {
    const p = task.prompt(input);
    const res = await fetch(`${this.url}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(this.o.timeoutMs ?? env.aiTimeoutMs),
      body: JSON.stringify({
        model: this.modelFor(task.kind),
        stream: false,
        think: this.modelFor(task.kind).startsWith('qwen3') ? false : undefined,
        format: z.toJSONSchema(task.schema),
        keep_alive: '30m',
        options: { temperature: 0.2, num_predict: task.maxTokens ?? 500 },
        messages: [{ role: 'system', content: p.system }, { role: 'user', content: p.user, ...(p.images ? { images: p.images } : {}) }],
      }),
    });
    if (!res.ok) throw new Error(`Ollama answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { message?: { content?: string } };
    const out = task.schema.parse(JSON.parse(body.message?.content ?? ''));
    task.check?.(input, out);
    return out;
  }
}

export class FallbackAIProvider implements AIProvider {
  readonly name = 'fallback' as const;
  modelFor() { return 'rules'; }
  async run<I, O>(task: AiTask<I, O>, input: I): Promise<O> { return task.schema.parse(await task.fallback(input)); }
}

let probe: { at: number; ok: boolean; url: string } | null = null;
/** Is Ollama reachable? Cached for 30 s so the app stays quick when it is not installed. */
export async function ollamaUp(url = env.ollamaUrl): Promise<boolean> {
  if (probe && probe.url === url && Date.now() - probe.at < 30_000) return probe.ok;
  const ok = await fetch(`${url}/api/version`, { signal: AbortSignal.timeout(800) }).then((r) => r.ok, () => false);
  probe = { at: Date.now(), ok, url };
  return ok;
}

export async function runTask<I, O>(task: AiTask<I, O>, input: I, opts: AiOptions = {}): Promise<AiResult<O>> {
  const mode = opts.provider ?? env.aiProvider;
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  let error: string | undefined;
  if (mode === 'ollama' || (mode === 'auto' && (await ollamaUp(opts.ollamaUrl)))) {
    const p = new OllamaProvider(opts);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return { data: await guarded('The AI model', () => p.run(task, input)), provider: 'ollama', model: p.modelFor(task.kind), latencyMs: took(), fallbackUsed: false };
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        // Only bad output is worth a second try; a dead or slow server is not.
        if (!(e instanceof z.ZodError || e instanceof SyntaxError || e instanceof BadOutput)) break;
      }
    }
  }
  const f = new FallbackAIProvider();
  return { data: await f.run(task, input), provider: 'fallback', model: f.modelFor(), latencyMs: took(), fallbackUsed: true, error };
}
