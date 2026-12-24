import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { hi } from '@/lib/i18n/hi';
import { te } from '@/lib/i18n/te';
import { translate } from '@/lib/i18n';

/** Every t('...') on a screen that guests, waiters or kitchen staff use. */
function strings(): string[] {
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
  const files = ['src/app/t', 'src/app/waiter', 'src/app/kds', 'src/app/me', 'src/app/pay', 'src/app/f', 'src/app/b', 'src/app/login', 'src/app/signup', 'src/components/order'].flatMap(walk).concat(['src/components/ui.tsx', 'src/components/compliance.tsx', 'src/components/stock.tsx']);
  const out = new Set<string>();
  const grab = (n: ts.Expression) => { if (ts.isStringLiteralLike(n)) out.add(n.text); else if (ts.isConditionalExpression(n)) { grab(n.whenTrue); grab(n.whenFalse); } };
  for (const f of files) {
    const visit = (n: ts.Node) => { if (ts.isCallExpression(n) && n.expression.getText() === 't' && n.arguments[0]) grab(n.arguments[0]); ts.forEachChild(n, visit); };
    visit(ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  }
  return [...out];
}
describe('PLT-06 Hindi and Telugu', () => {
  it('covers every string on guest, waiter and kitchen screens', () => {
    const all = strings();
    expect(all.length).toBeGreaterThan(200);
    expect(all.filter((s) => !hi[s])).toEqual([]);
    expect(all.filter((s) => !te[s])).toEqual([]);
  });
  it('keeps the same placeholders and uses the right script', () => {
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const [d, script] of [[hi, /[\u0900-\u097F]/], [te, /[\u0C00-\u0C7F]/]] as const) for (const [k, v] of Object.entries(d)) { expect(slots(v), k).toEqual(slots(k)); expect(v, k).toMatch(script); }
  });
  it('falls back to English, and handles one of something', () => {
    expect(translate('te', 'Not translated {n}', { n: 2 })).toBe('Not translated 2');
    expect(translate('en', '{n} days left', { n: 1 })).toBe('1 day left');
  });
});
