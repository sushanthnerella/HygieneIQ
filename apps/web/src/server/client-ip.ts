import http from 'node:http';
import { env } from './env';

const PEER = 'x-hiq-peer';
/**
 * Notes the address each connection really came from. Next.js only passes on X-Forwarded-For, which anyone can write,
 * so the socket's own address is added here, replacing whatever the caller sent under this name.
 */
export function recordPeers() {
  const p = http.Server.prototype as unknown as { emit(e: string, ...a: unknown[]): boolean; __hiq?: true };
  if (p.__hiq) return;
  p.__hiq = true;
  const emit = p.emit;
  p.emit = function (e, ...a) {
    if (e === 'request') { const q = a[0] as http.IncomingMessage; q.headers[PEER] = q.socket.remoteAddress ?? ''; }
    return emit.call(this, e, ...a);
  };
}
/**
 * The caller's address, for rate limits and Wi-Fi-only check-in. Each proxy adds the address it saw to the end of
 * X-Forwarded-For, so with TRUST_PROXY=1 (one proxy of ours in front) the last entry is the truth and the rest is hearsay.
 */
export function clientIp(req: Request): string {
  const chain = (req.headers.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean), peer = req.headers.get(PEER);
  const ip = env.trustProxy ? (chain.at(-env.trustProxy) ?? peer) : (peer ?? chain.at(-1));
  return ip?.replace(/^::ffff:/, '') || 'local';
}
