import { guarded } from './breaker';
import { env } from './env';
import { ApiError } from './errors';

/** Calls the Python vision service. Its own messages (camera unreachable, bad link) are passed on. */
export async function vision<T>(path: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
  let res: Response;
  try {
    res = await guarded('The camera service', () => fetch(`${env.visionUrl}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', 'x-vision-secret': env.visionSecret }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) }));
  } catch { throw new ApiError(503, 'The camera service is not running. Start it and try again.', 'vision_down'); }
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { detail?: unknown };
    throw new ApiError(res.status === 422 ? 422 : 502, typeof d.detail === 'string' ? d.detail : 'The camera service could not do that', 'vision_error');
  }
  return res.headers.get('content-type')?.includes('json') ? (res.json() as Promise<T>) : (Buffer.from(await res.arrayBuffer()) as T);
}
