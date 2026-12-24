import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runTask, type AiTask } from '@/server/ai/provider';

const task: AiTask<{ dish: string }, { text: string }> = {
  name: 'test_task', kind: 'text',
  schema: z.object({ text: z.string().min(1) }),
  prompt: (i) => ({ system: 'You write JSON.', user: `Dish: ${i.dish}` }),
  fallback: (i) => ({ text: `Fallback for ${i.dish}` }),
};

let server: http.Server | undefined;
const requests: Record<string, unknown>[] = [];
async function mockOllama(reply: (n: number) => { status?: number; content: string; delayMs?: number }) {
  requests.length = 0;
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      requests.push(JSON.parse(raw));
      const r = reply(requests.length);
      setTimeout(() => {
        res.writeHead(r.status ?? 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: { role: 'assistant', content: r.content } }));
      }, r.delayMs ?? 0);
    });
  });
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(() => { server?.closeAllConnections(); server?.close(); server = undefined; });

describe('M0 AIProvider', () => {
  it('fallback provider is deterministic and needs no network', async () => {
    const a = await runTask(task, { dish: 'Dosa' }, { provider: 'fallback' });
    const b = await runTask(task, { dish: 'Dosa' }, { provider: 'fallback' });
    expect(a.data).toEqual({ text: 'Fallback for Dosa' });
    expect(b.data).toEqual(a.data);
    expect(a.fallbackUsed).toBe(true);
  });

  it('calls Ollama with a JSON schema and the configured model', async () => {
    const url = await mockOllama(() => ({ content: '{"text":"Crisp and golden"}' }));
    const r = await runTask(task, { dish: 'Dosa' }, { provider: 'ollama', ollamaUrl: url, textModel: 'qwen-test' });
    expect(r).toMatchObject({ data: { text: 'Crisp and golden' }, provider: 'ollama', model: 'qwen-test', fallbackUsed: false });
    expect(requests[0].model).toBe('qwen-test');
    expect(requests[0].stream).toBe(false);
    expect((requests[0].format as { type: string }).type).toBe('object');
  });

  it('retries once on invalid output, then falls back and says so', async () => {
    const url = await mockOllama(() => ({ content: 'not json' }));
    const r = await runTask(task, { dish: 'Idli' }, { provider: 'ollama', ollamaUrl: url });
    expect(requests).toHaveLength(2);
    expect(r.fallbackUsed).toBe(true);
    expect(r.data.text).toBe('Fallback for Idli');
    expect(r.error).toBeTruthy();
  });

  it('rejects a caption that invents a discount', async () => {
    const { captionTask } = await import('@/server/ai/tasks');
    const url = await mockOllama(() => ({ content: '{"caption":"Use code BIRYANI15 for 15% off today!","hashtags":["#a1","#b2","#c3"]}' }));
    const r = await runTask(captionTask, { dish: 'Biryani', offer: '', couponCode: 'BIRYANI15', lang: 'en', restaurant: 'R', city: '' }, { provider: 'ollama', ollamaUrl: url, writingModel: 'writer' });
    expect(requests[0].model).toBe('writer');
    expect(r.fallbackUsed).toBe(true);
    expect(r.error).toMatch(/made up a number/);
    expect(r.data.caption).not.toContain('%');
  });
  it('falls back when Ollama is down or too slow', async () => {
    const down = await runTask(task, { dish: 'Vada' }, { provider: 'ollama', ollamaUrl: 'http://127.0.0.1:1' });
    expect(down.fallbackUsed).toBe(true);
    const url = await mockOllama(() => ({ content: '{"text":"late"}', delayMs: 2000 }));
    const slow = await runTask(task, { dish: 'Vada' }, { provider: 'ollama', ollamaUrl: url, timeoutMs: 100 });
    expect(slow.fallbackUsed).toBe(true);
  });
});
