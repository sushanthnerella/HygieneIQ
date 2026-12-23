import type { Route } from './router';
/** Replaced by real session resolution in M1. */
export async function resolveCtx(_req: Request, _url: URL, _route: Route): Promise<unknown> { return null; }
