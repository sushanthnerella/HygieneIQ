import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { Prisma, type PrismaClient } from '@prisma/client';
import { decrypt, encrypt, sha256 } from './crypto';
import { prisma } from './db';
import { env } from './env';
import { ApiError, must } from './errors';
import { tableToken } from './modules/outlet';

const MAGIC = Buffer.from('HIQ1');
const models = Prisma.dmmf.datamodel.models;
/** Logins and codes never leave the server they were made on. */
const SCOPED = models.filter((m) => m.fields.some((f) => f.name === 'outletId') && !['AuthSession', 'OtpChallenge', 'Membership', 'CameraLink'].includes(m.name));
/** Parents before children, so foreign keys hold while importing. */
const ORDER = (() => {
  const out: typeof SCOPED = [], names = new Set(SCOPED.map((m) => m.name));
  const visit = (m: (typeof SCOPED)[number]) => { if (out.includes(m)) return; for (const f of m.fields) if (f.kind === 'object' && f.relationFromFields?.length && names.has(f.type) && f.type !== m.name) visit(SCOPED.find((x) => x.name === f.type)!); out.push(m); };
  SCOPED.forEach(visit);
  return out;
})();
const ENCRYPTED: Record<string, string[]> = { Staff: ['bankEnc'], Camera: ['sourceEnc'] };
type Row = Record<string, unknown>;
type Table = { findMany(a?: object): Promise<Row[]>; createMany(a: { data: Row[] }): Promise<unknown> };
const table = (db: Prisma.TransactionClient | PrismaClient, name: string) => (db as unknown as Record<string, Table>)[name[0].toLowerCase() + name.slice(1)];

interface Bundle { version: 1; exportedAt: string; organisation: Row; outlet: Row; users: Row[]; memberships: Row[]; tables: Record<string, Row[]>; files: Record<string, string> }

async function collect(outletId: string): Promise<Bundle> {
  const outlet = must(await prisma.outlet.findUnique({ where: { id: outletId } }), 'Restaurant not found');
  const memberships = await prisma.membership.findMany({ where: { outletId } });
  const tables: Record<string, Row[]> = {};
  for (const m of ORDER) {
    const rows = await table(prisma, m.name).findMany({ where: { outletId }, orderBy: { id: 'asc' } });
    // Decrypted here and re-encrypted with the new machine's own key. The bundle itself is encrypted.
    for (const f of ENCRYPTED[m.name] ?? []) for (const r of rows) if (r[f]) r[f] = decrypt(r[f] as string);
    tables[m.name] = rows;
  }
  const files: Record<string, string> = {};
  for (const f of tables.FileAsset) files[f.path as string] = (await fs.readFile(path.join(env.dataDir, 'files', f.path as string))).toString('base64');
  return { version: 1, exportedAt: new Date().toISOString(), organisation: await prisma.organisation.findUniqueOrThrow({ where: { id: outlet.organisationId } }), outlet, users: await prisma.user.findMany({ where: { id: { in: memberships.map((m) => m.userId) } } }), memberships, tables, files };
}
const key = (pass: string, salt: Buffer) => scryptSync(pass, salt, 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export async function exportBundle(outletId: string, passphrase: string): Promise<Buffer> {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(passphrase, salt), iv);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify(await collect(outletId)))), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}
export function openBundle(raw: Buffer, passphrase: string): Bundle {
  const bad = new ApiError(400, 'Wrong passphrase, or the file is damaged', 'bad_bundle');
  if (!raw.subarray(0, 4).equals(MAGIC)) throw new ApiError(400, 'This is not a HygieneIQ export file', 'bad_bundle');
  try {
    const d = createDecipheriv('aes-256-gcm', key(passphrase, raw.subarray(4, 20)), raw.subarray(20, 32));
    d.setAuthTag(raw.subarray(32, 48));
    return JSON.parse(gunzipSync(Buffer.concat([d.update(raw.subarray(48)), d.final()])).toString('utf8')) as Bundle;
  } catch { throw bad; }
}
/** JSON has no dates or database NULLs for Json columns; put both back using the schema. */
function revive(model: string, r: Row): Row {
  const out: Row = {};
  for (const f of models.find((m) => m.name === model)!.fields) {
    if (f.kind === 'object' || !(f.name in r)) continue;
    const v = r[f.name];
    out[f.name] = v === null ? (f.type === 'Json' ? Prisma.DbNull : null) : f.type === 'DateTime' ? new Date(v as string) : v;
  }
  return out;
}
/** All or nothing: every row goes in within one transaction, and files are written first and removed if it fails. */
export async function importBundle(raw: Buffer, passphrase: string): Promise<{ outletId: string; name: string; rows: number }> {
  const b = openBundle(raw, passphrase), outletId = b.outlet.id as string;
  if (env.mode === 'onprem' && (await prisma.outlet.count())) throw new ApiError(409, 'This PC already has a restaurant. Import needs an empty install.', 'not_empty');
  if (await prisma.outlet.findUnique({ where: { id: outletId } })) throw new ApiError(409, 'This restaurant is already here', 'exists');
  const root = path.join(env.dataDir, 'files');
  const dir = path.join(root, outletId);
  await fs.mkdir(dir, { recursive: true });
  let rows = 0;
  try {
    for (const [rel, data] of Object.entries(b.files)) {
      const to = path.resolve(root, rel);
      if (path.dirname(to) !== path.resolve(dir)) throw new ApiError(400, 'The file contains an unsafe path', 'bad_bundle');
      await fs.writeFile(to, Buffer.from(data, 'base64'), { mode: 0o600 });
    }
    await prisma.$transaction(async (tx) => {
      await tx.organisation.upsert({ where: { id: b.organisation.id as string }, update: {}, create: revive('Organisation', b.organisation) as never });
      await tx.outlet.create({ data: revive('Outlet', b.outlet) as never });
      // Someone may already have an account here with the same phone; keep theirs and point to it.
      const same = new Map<string, string>();
      for (const u of b.users) {
        const old = await tx.user.findFirst({ where: { OR: [{ id: u.id as string }, ...(u.phone ? [{ phone: u.phone as string }] : []), ...(u.email ? [{ email: u.email as string }] : [])] } });
        if (old) same.set(u.id as string, old.id); else await tx.user.create({ data: { ...revive('User', u), isPlatformAdmin: false } as never });
      }
      const user = (id: unknown) => same.get(id as string) ?? id;
      for (const m of b.memberships) await tx.membership.create({ data: { ...revive('Membership', m), userId: user(m.userId) } as never });
      for (const m of ORDER) {
        const data = (b.tables[m.name] ?? []).map((r) => { const x = revive(m.name, r); x.outletId = outletId; if (m.name === 'Staff') x.userId = user(x.userId); for (const f of ENCRYPTED[m.name] ?? []) if (x[f]) x[f] = encrypt(x[f] as string); return x; });
        for (let i = 0; i < data.length; i += 500) await table(tx, m.name).createMany({ data: data.slice(i, i + 500) });
        rows += data.length;
      }
    }, { maxWait: 30_000, timeout: 600_000 });
  } catch (e) { await fs.rm(dir, { recursive: true, force: true }); throw e; }
  return { outletId, name: b.outlet.name as string, rows };
}
/** One hash per table, for checking that two databases hold the same restaurant. */
export async function fingerprint(outletId: string): Promise<Record<string, string>> {
  const b = await collect(outletId), h = (v: unknown) => sha256(JSON.stringify(v)).slice(0, 16), out: Record<string, string> = { outlet: h(b.outlet), users: h(b.users), memberships: h(b.memberships) };
  for (const [k, v] of Object.entries(b.tables)) if (v.length) out[k] = `${v.length}:${h(v)}`;
  out.files = h(Object.entries(b.files).sort().map(([p, d]) => [p, createHash('sha256').update(d).digest('hex')]));
  out.bank = h(b.tables.Staff.map((s) => s.bankEnc));
  out.qr = h(b.tables.DiningTable.map((t) => tableToken(b.outlet as never, t as never)));
  return out;
}
