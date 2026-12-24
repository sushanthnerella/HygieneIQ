import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { sha256 } from './crypto';
import { prisma } from './db';
import { env } from './env';

const run = promisify(execFile);
const KEEP = 14;
function dbFile(): string {
  const u = process.env.DATABASE_URL ?? '';
  if (!u.startsWith('file:')) throw new Error('These backups are for the local SQLite database. For Postgres use pg_dump or your host’s backups.');
  return path.resolve(/* turbopackIgnore: true */ u.slice(5).split('?')[0]);
}
async function walk(dir: string, base = dir): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) out.push(...(e.isDirectory() ? await walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]));
  return out.sort();
}
const hashes = async (dir: string) => Object.fromEntries(await Promise.all((await walk(dir)).filter((f) => f !== 'manifest.json').map(async (f) => [f, sha256(await fs.readFile(path.join(dir, f)))] as const)));

/** Safe while the app is running: SQLite writes a consistent copy. Keeps the newest 14. */
export async function createBackup(outDir: string): Promise<string> {
  dbFile();
  await fs.mkdir(outDir, { recursive: true, mode: 0o700 });
  const work = await fs.mkdtemp(path.join(outDir, '.work-'));
  try {
    await prisma.$executeRawUnsafe(`VACUUM INTO '${path.join(work, 'app.db').replaceAll("'", "''")}'`);
    await fs.cp(path.join(env.dataDir, 'files'), path.join(work, 'files'), { recursive: true }).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; });
    await fs.writeFile(path.join(work, 'manifest.json'), JSON.stringify({ app: 'hygieneiq', version: 1, createdAt: new Date().toISOString(), sha256: await hashes(work) }, null, 1));
    const file = path.join(outDir, `hygieneiq-${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`);
    await run('tar', ['-czf', file, '-C', work, '.']);
    await fs.chmod(file, 0o600);
    const old = (await fs.readdir(outDir)).filter((f) => /^hygieneiq-.*\.tar\.gz$/.test(f)).sort().slice(0, -KEEP);
    for (const f of old) await fs.rm(path.join(outDir, f));
    return file;
  } finally { await fs.rm(work, { recursive: true, force: true }); }
}
/** Checks everything before touching current data, which is moved aside rather than deleted. Stop the app first. */
export async function restoreBackup(file: string): Promise<string> {
  const db = dbFile(), work = await fs.mkdtemp(path.join(env.dataDir, '.restore-'));
  try {
    await run('tar', ['-xzf', file, '-C', work, '--no-same-owner']);
    const m = JSON.parse(await fs.readFile(path.join(work, 'manifest.json'), 'utf8')) as { app: string; sha256: Record<string, string> };
    if (m.app !== 'hygieneiq' || JSON.stringify(Object.entries(await hashes(work)).sort()) !== JSON.stringify(Object.entries(m.sha256).sort())) throw new Error('This backup is damaged. Nothing was changed.');
    const check = new PrismaClient({ datasources: { db: { url: `file:${path.join(work, 'app.db')}` } } });
    try { const r = await check.$queryRawUnsafe<{ integrity_check: string }[]>('PRAGMA integrity_check'); if (r[0]?.integrity_check !== 'ok') throw new Error('The database in this backup is damaged. Nothing was changed.'); } finally { await check.$disconnect(); }
    await prisma.$disconnect();
    const aside = path.join(env.dataDir, `before-restore-${Date.now()}`);
    await fs.mkdir(aside, { mode: 0o700 });
    const move = (from: string, to: string) => fs.rename(from, to).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e; });
    for (const s of ['', '-wal', '-shm', '-journal']) await move(db + s, path.join(aside, path.basename(db) + s));
    await move(path.join(env.dataDir, 'files'), path.join(aside, 'files'));
    await fs.rename(path.join(work, 'app.db'), db);
    await move(path.join(work, 'files'), path.join(env.dataDir, 'files'));
    return aside;
  } finally { await fs.rm(work, { recursive: true, force: true }); }
}
