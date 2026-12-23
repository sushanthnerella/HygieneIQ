import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { env } from './env';

const key = (purpose: string) => createHmac('sha256', env.secret).update(purpose).digest();

/** AES-256-GCM for bank details and camera credentials. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key('field-encryption'), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function decrypt(enc: string): string {
  const b = Buffer.from(enc, 'base64');
  const d = createDecipheriv('aes-256-gcm', key('field-encryption'), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
export function hashSecret(s: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(s, salt, 32).toString('hex')}`;
}
export function verifySecret(s: string, hash: string | null | undefined): boolean {
  if (!hash) return false;
  const [salt, h] = hash.split(':');
  return timingSafeEqual(scryptSync(s, Buffer.from(salt, 'hex'), 32), Buffer.from(h, 'hex'));
}
export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url');
export const randomDigits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');
export const hmac = (secret: string, msg: string) => createHmac('sha256', secret).update(msg).digest('base64url');
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
