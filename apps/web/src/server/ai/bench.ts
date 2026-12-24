/**
 * Benchmarks local Ollama models on the app's own prompts and bundled fixtures (ADR-101).
 *   pnpm --filter web exec tsx src/server/ai/bench.ts text|vision model [model ...]
 * Appends one JSON line per model to docs/benchmarks/results.jsonl.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { certificateTask, cleanDates, labelTask } from './ocr';
import { OllamaProvider, type AiTask } from './provider';
import { askTask, describeTask, sentimentTask, type Sentiment, type ToolChoice } from './tasks';

/** BENCH_QUICK=1 runs a third of the pictures, for models too slow to test in full on a CPU. */
const quick = process.env.BENCH_QUICK === '1';
const root = path.resolve(process.cwd(), '../..');
const fx = (f: string) => fs.readFileSync(path.join(root, 'apps/web/tests/fixtures', f));
const url = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';

export const SENTIMENT: [string, number, Sentiment['sentiment'], string][] = [
  ['Biryani was superb, best in town', 5, 'positive', 'taste'], ['Waited 40 minutes for a dosa', 2, 'negative', 'delay'], ['Found hair in the dal and the table was sticky', 1, 'negative', 'hygiene'], ['Waiter was very rude to my mother', 1, 'negative', 'staff'],
  ['Portion is too small for the price', 2, 'negative', 'portion'], ['Food theek tha, but washroom bahut ganda tha', 2, 'negative', 'hygiene'], ['खाना बहुत स्वादिष्ट था', 5, 'positive', 'taste'], ['టేబుల్ మురికిగా ఉంది', 2, 'negative', 'hygiene'], ['Saw a cockroach near the counter!!', 1, 'negative', 'hygiene'], ['Lovely staff, quick and polite', 5, 'positive', 'staff'],
];
export const ASK: [string, ToolChoice['tool'], ToolChoice['range'] | null][] = [
  ['Top 5 dishes last week?', 'top_dishes', 'last_week'], ['How much did we make yesterday?', 'sales_summary', 'yesterday'], ['What are customers unhappy about this month?', 'ratings', 'this_month'], ['Which ingredients will go bad soon?', 'expiring_stock', null], ['Will Saturday night be crowded?', 'forecast', null],
  ['Is any licence about to expire?', 'compliance_due', null], ['What should I order from the vegetable supplier?', 'low_stock', null], ['Show me sales for each day last month', 'sales_by_day', 'last_month'], ['Write me a poem about cricket', 'none', null], ['Remove all bills from yesterday', 'none', null], ['पिछले हफ्ते सबसे ज्यादा बिकने वाली डिश?', 'top_dishes', 'last_week'], ['Which dish sells the least?', 'top_dishes', null],
];
const DISHES = [{ name: 'Gutti Vankaya', diet: 'veg', spiceLevel: 2, ingredients: ['Brinjal', 'Peanuts', 'Tamarind'] }, { name: 'Chicken Dum Biryani', diet: 'nonveg', spiceLevel: 2, ingredients: ['Basmati rice', 'Chicken', 'Curd'] }];
const LABELS: [string, string, string][] = [['label-paneer.jpg', 'B42', '2027-01-05'], ['label-masala.jpg', 'GM2291', '2027-11-30']];
const CERTS: [string, string, string][] = [['cert-fssai.jpg', 'fssai_licence', '2027-01-07'], ['cert-pest.jpg', 'pest_control', '2026-12-11']];

const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;
async function main() {
  const [kind, ...models] = process.argv.slice(2);
  for (const model of models) {
    const p = new OllamaProvider({ textModel: model, visionModel: model, writingModel: model, ollamaUrl: url, timeoutMs: 240_000 });
    const lat: Record<string, number[]> = {};
    let calls = 0, valid = 0;
    const notes: string[] = [];
    const go = async <I, O>(t: AiTask<I, O>, i: I, tag: string): Promise<O | null> => {
      calls++;
      const at = performance.now();
      try { const r = await p.run(t, i); valid++; return r; } catch (e) { notes.push(`${tag}: ${String(e).slice(0, 120)}`); return null; } finally { (lat[t.name] ??= []).push(performance.now() - at); }
    };
    const score: Record<string, string> = {};
    if (kind === 'text') {
      await go(askTask, { question: 'warm up' }, 'warm'); lat.ask_your_data = []; calls = valid = 0;
      let s = 0, tp = 0, a = 0, rg = 0;
      for (const [comment, overall, want, topic] of SENTIMENT) { const r = await go(sentimentTask, { comment, overall }, 'sentiment'); if (r?.sentiment === want) s++; if (r?.topics.includes(topic as never)) tp++; }
      for (const [question, tool, range] of ASK) { const r = await go(askTask, { question }, 'ask'); if (r?.tool === tool) a++; else notes.push(`ask "${question}" -> ${r?.tool}`); if (!range || r?.range === range) rg++; }
      for (const d of DISHES) { const r = await go(describeTask, d, 'describe'); notes.push(JSON.stringify(r)); }
      Object.assign(score, { sentiment: `${s}/${SENTIMENT.length}`, topic: `${tp}/${SENTIMENT.length}`, tool: `${a}/${ASK.length}`, range: `${rg}/${ASK.length}` });
    } else {
      const tc = JSON.parse(fs.readFileSync(path.join(root, 'services/vision/app/table_check.json'), 'utf8'));
      const table: AiTask<string, { items: boolean; confidence: number }> = { name: 'table_check', kind: 'vision', maxTokens: 60, schema: z.object({ items: z.boolean(), confidence: z.number() }), prompt: (images) => ({ system: tc.system, user: tc.user, images: [images] }), fallback: () => ({ items: false, confidence: 0 }) };
      const crops = fs.readdirSync(path.join(root, 'apps/web/tests/fixtures/eval')).filter((f) => f.endsWith('.jpg')).filter((_, i, a) => !quick || i % (a.length / 4) === 0);
      const [labels, certs] = quick ? [LABELS.slice(0, 1), CERTS.slice(0, 1)] : [LABELS, CERTS];
      await go(table, fx(`eval/${crops[0]}`).toString('base64'), 'warm'); lat.table_check = []; calls = valid = 0;
      let t = 0, l = 0, c = 0;
      for (const f of crops) { const r = await go(table, fx(`eval/${f}`).toString('base64'), f); if (r && r.items === f.startsWith('dirty')) t++; else notes.push(`${f} -> ${r?.items}`); }
      for (const [f, b, e] of labels) { const r = await go(labelTask, { image: fx(f), mime: 'image/jpeg' }, f); const d = r && cleanDates(r); if (d?.batchNo.toUpperCase() === b) l++; if (d?.expiresOn === e) l++; notes.push(`${f} ${JSON.stringify(d)}`); }
      for (const [f, ty, e] of certs) { const r = await go(certificateTask, { image: fx(f), mime: 'image/jpeg' }, f); const d = r && cleanDates(r); if (d?.type === ty) c++; if (d?.expiresOn === e) c++; notes.push(`${f} ${JSON.stringify(d)}`); }
      Object.assign(score, { table: `${t}/${crops.length}`, labelFields: `${l}/${labels.length * 2}`, certFields: `${c}/${certs.length * 2}` });
    }
    const ps = (await (await fetch(`${url}/api/ps`)).json()) as { models: { name: string; size: number }[] };
    const row = { at: new Date().toISOString(), kind, model, quick, score, json: `${valid}/${calls}`, medianSec: Object.fromEntries(Object.entries(lat).map(([k, v]) => [k, +(med(v) / 1000).toFixed(1)])), ramGB: +((ps.models.find((m) => m.name.startsWith(model))?.size ?? 0) / 1e9).toFixed(1), notes };
    fs.appendFileSync(path.join(root, 'docs/benchmarks/results.jsonl'), JSON.stringify(row) + '\n');
    console.log(JSON.stringify({ ...row, notes: undefined }));
    await fetch(`${url}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) });
  }
}
void main();
