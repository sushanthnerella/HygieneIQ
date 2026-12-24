import net from 'node:net';
import { formatDateTime } from '@/lib/time';
import { ctxFor, type Ctx } from './ctx';
import { env } from './env';
import { raiseAlert } from './modules/alerts';

const ESC = 0x1b, GS = 0x1d, WIDTH = 48; // 80 mm paper, normal font
/** Printers of this kind have no Hindi, Telugu or rupee glyphs, so text is reduced to plain letters. */
const plain = (s: string) => s.replace(/₹/g, 'Rs.').normalize('NFKD').replace(/[^\x20-\x7e]/g, '');

export class Ticket {
  private out: Buffer[] = [Buffer.from([ESC, 0x40])];
  raw(...b: number[]) { this.out.push(Buffer.from(b)); return this; }
  center(on = true) { return this.raw(ESC, 0x61, on ? 1 : 0); }
  big(on = true) { return this.raw(GS, 0x21, on ? 0x11 : 0).raw(ESC, 0x45, on ? 1 : 0); }
  line(s = '') { this.out.push(Buffer.from(`${plain(s)}\n`, 'latin1')); return this; }
  row(l: string, r: string) { const a = plain(l), b = plain(r); return this.line(a.slice(0, WIDTH - b.length - 1).padEnd(WIDTH - b.length) + b); }
  rule() { return this.line('-'.repeat(WIDTH)); }
  cut() { this.line().line().line(); return this.raw(GS, 0x56, 0x42, 0); }
  bytes() { return Buffer.concat(this.out); }
}
export function send(host: string, data: Buffer): Promise<void> {
  const [h, p] = host.split(':');
  return new Promise((ok, no) => {
    const s = net.connect({ host: h, port: Number(p || 9100), timeout: 4000 }, () => s.end(data));
    s.once('close', (failed) => { if (!failed) ok(); }).once('error', no).once('timeout', () => { s.destroy(); no(new Error('The printer did not answer')); });
  });
}
/** Prints the kitchen ticket in the background. If the printer is off, the manager is told; the order carries on. */
export async function printKot(outletId: string, ticketId: string): Promise<void> {
  const c: Ctx = await ctxFor(outletId);
  if (env.mode !== 'onprem' || !c.settings.printerHost) return;
  const k = await c.db.ticket.findUnique({ where: { id: ticketId }, include: { order: { include: { items: true, session: { include: { table: true } } } } } });
  if (!k) return;
  const t = new Ticket().center().line(`KOT ${k.number}`).big().line(k.order.session.table ? `TABLE ${k.order.session.table.number}` : k.order.session.label).big(false).line(formatDateTime(k.createdAt, c.tz)).center(false).rule();
  for (const i of k.order.items.filter((x) => x.status === 'active')) {
    t.raw(ESC, 0x45, 1).line(`${i.qty} x ${i.name}${i.variantName ? ` (${i.variantName})` : ''}`).raw(ESC, 0x45, 0);
    const extra = [...(i.addOns as { name: string }[]).map((a) => `+ ${a.name}`), i.notes].filter(Boolean).join(', ');
    if (extra) t.line(`    ${extra}`);
  }
  if (k.order.note) t.rule().line(k.order.note);
  try { await send(c.settings.printerHost, t.cut().bytes()); }
  catch { await raiseAlert(c, { kind: 'printer', title: `Kitchen printer is not answering. KOT ${k.number} is on the kitchen screen.`, targetRole: 'manager', priority: 'high' }); }
}
