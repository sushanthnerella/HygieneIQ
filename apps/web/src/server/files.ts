import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Ctx } from './ctx';
import { sha256, randomToken } from './crypto';
import { env } from './env';
import { bad, forbidden, must } from './errors';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** Trusts the bytes, not the claimed type. */
export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (b.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  return null;
}
/** Menu photos: about a third of the size of a JPEG, no wider than any phone needs, and without the place and time a phone hides inside. */
export async function toWebp(dataUrl: string, max = 900): Promise<Buffer> {
  try { return await sharp(decodeDataUrl(dataUrl), { limitInputPixels: 50_000_000 }).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer(); }
  catch { throw bad('Use a PNG, JPG or WebP photo'); }
}
export const toJpeg = (b: Buffer) => sharp(b).jpeg({ quality: 85 }).toBuffer();
export const decodeDataUrl = (u: string) => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64');
const filesRoot = () => path.join(/* turbopackIgnore: true */ env.dataDir, 'files');

export async function saveFile(c: Ctx, kind: string, data: Buffer | string, o: { sensitive?: boolean; expiresAt?: Date; imagesOnly?: boolean } = {}) {
  const buf = typeof data === 'string' ? decodeDataUrl(data) : data;
  const mime = sniff(buf);
  if (!mime || (o.imagesOnly && !mime.startsWith('image/'))) throw bad(o.imagesOnly ? 'Use a PNG, JPG or WebP photo' : 'Use a PNG, JPG, WebP or PDF file');
  const rel = path.join(c.outletId, `${randomToken(12)}.${EXT[mime]}`);
  await fs.mkdir(path.join(filesRoot(), c.outletId), { recursive: true });
  await fs.writeFile(path.join(filesRoot(), rel), buf, { mode: 0o600 });
  return c.db.fileAsset.create({
    data: { outletId: c.outletId, kind, path: rel, mime, size: buf.length, sha256: sha256(buf), sensitive: o.sensitive ?? false, expiresAt: o.expiresAt, createdAt: c.now() },
  });
}
export async function readFile(c: Ctx, id: string) {
  const f = must(await c.db.fileAsset.findUnique({ where: { id } }), 'File not found');
  return { file: f, data: await fs.readFile(path.join(filesRoot(), f.path)) };
}
export async function deleteFile(c: Ctx, id: string) {
  const f = await c.db.fileAsset.findUnique({ where: { id } });
  if (!f) return;
  await fs.rm(path.join(filesRoot(), f.path), { force: true });
  await c.db.fileAsset.delete({ where: { id } });
}
export function fileResponse(data: Buffer, mime: string, name?: string, cache = 'private, max-age=300') {
  return new Response(new Uint8Array(data), {
    headers: { 'content-type': mime, 'cache-control': cache, ...(name ? { 'content-disposition': `inline; filename="${name.replace(/[^\w.-]+/g, '-')}"` } : {}) },
  });
}
/** Staff ID, medical and payroll files are limited to the people who need them. */
export function assertCanRead(c: Ctx, f: { sensitive: boolean; kind: string }) {
  const ok = ['owner', 'manager', ...(f.kind === 'payslip' ? [] : ['consultant'])]; // consultants audit food safety, not pay
  if (f.sensitive && !ok.includes(c.actor?.role ?? '')) throw forbidden();
}
