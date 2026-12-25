import fs from 'node:fs/promises';
import path from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import type { CameraLink } from '@prisma/client';
import { decrypt, encrypt, randomToken } from './crypto';
import { env } from './env';
import { ApiError } from './errors';
import { kv, withLock } from './kv';

/**
 * Cameras sit behind the restaurant's router, where a hosted server cannot reach them, and opening the router to the internet
 * would let anyone try the camera's password. So a small program on the restaurant's own PC reads the cameras and calls us.
 * We never call it: it asks every 2 seconds whether there is something to do. Video stays in the restaurant.
 */
const ONLINE_SEC = 20;
const k = { seen: (id: string) => `link-seen:${id}`, job: (id: string) => `link-job:${id}`, result: (job: string) => `link-result:${job}` };
export interface LinkJob { id: string; kind: 'probe' | 'discover'; input: unknown }

export const linkOnline = async (l: CameraLink | null) => !!l && (await kv().get(k.seen(l.id))) !== null;
export const linkSeen = (id: string) => kv().set(k.seen(id), '1', ONLINE_SEC);

/** Asks the restaurant's PC to do something and waits for the answer. One question at a time per restaurant. */
export async function askLink<T>(link: CameraLink | null, kind: LinkJob['kind'], input: unknown, timeoutMs: number): Promise<T> {
  if (!link || !(await linkOnline(link))) throw new ApiError(503, 'The camera link is not running. Start it on the restaurant’s PC and try again.', 'link_offline');
  const out = await withLock(`camera-link:${link.id}`, async () => {
    const id = randomToken(12);
    // The question can hold a camera password, so it is stored encrypted.
    await kv().set(k.job(link.id), encrypt(JSON.stringify({ id, kind, input })), timeoutMs / 1000);
    for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((ok) => setTimeout(ok, 250))) {
      const raw = await kv().get(k.result(id));
      if (raw === null) continue;
      await kv().del(k.result(id));
      return JSON.parse(raw) as { ok: true; data: T } | { ok: false; error: string };
    }
    await kv().del(k.job(link.id));
    return { ok: false as const, error: 'The restaurant’s PC did not answer in time. Check its internet and try again.' };
  }, 60_000);
  if (!out) throw new ApiError(409, 'Another camera check is running. Wait a few seconds and try again.', 'link_busy');
  if (!out.ok) throw new ApiError(422, out.error, 'vision_error');
  return out.data;
}
/** Hands the waiting question over once. */
export async function takeJob(linkId: string): Promise<LinkJob | null> {
  const raw = await kv().get(k.job(linkId));
  if (raw === null) return null;
  await kv().del(k.job(linkId));
  const job = JSON.parse(decrypt(raw)) as LinkJob;
  await kv().set(`link-owner:${job.id}`, linkId, 120);
  return job;
}
export async function finishJob(linkId: string, jobId: string, result: { ok: boolean; data?: unknown; error?: string }) {
  // Only the restaurant that was asked may answer.
  if ((await kv().get(`link-owner:${jobId}`)) !== linkId) throw new ApiError(404, 'Unknown job', 'not_found');
  await kv().set(k.result(jobId), JSON.stringify(result), 60);
}

/** The program as a zip with this restaurant's key inside, ready to double-click. */
export async function linkPackage(key: string): Promise<Buffer> {
  const root = process.env.VISION_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), '..', '..', 'services', 'vision');
  const files: Zippable = {};
  const add = async (rel: string, to = rel, mode = 0o644) => { files[`hygieneiq-camera-link/${to}`] = [new Uint8Array(await fs.readFile(path.join(/* turbopackIgnore: true */ root, rel))), { os: 3, attrs: (0o100000 | mode) << 16 }]; };
  try {
    for (const dir of ['app', 'models']) for (const f of await fs.readdir(path.join(/* turbopackIgnore: true */ root, dir))) if (/\.(py|json|onnx)$/.test(f)) await add(`${dir}/${f}`);
    await add('link/requirements.txt', 'requirements.txt');
    await add('link/README.txt', 'README.txt');
    await add('link/START-WINDOWS.bat', 'START-WINDOWS.bat');
    await add('link/setup-windows.ps1', 'setup-windows.ps1');
    await add('link/start-mac-linux.sh', 'start-mac-linux.sh', 0o755);
  } catch { throw new ApiError(503, 'The camera link files are missing on this server', 'link_files'); }
  files['hygieneiq-camera-link/link.json'] = new TextEncoder().encode(JSON.stringify({ web: env.publicUrl, key }, null, 2));
  return Buffer.from(zipSync(files, { level: 6 }));
}
