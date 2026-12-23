export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'error', public details?: unknown) { super(message); }
}
export const bad = (m: string, code = 'bad_request') => new ApiError(400, m, code);
export const forbidden = (m = 'You do not have access to this') => new ApiError(403, m, 'forbidden');
export const notFound = (m = 'Not found') => new ApiError(404, m, 'not_found');
export const conflict = (m: string, code = 'conflict') => new ApiError(409, m, code);
export function must<T>(v: T | null | undefined, m = 'Not found'): T {
  if (v === null || v === undefined) throw notFound(m);
  return v;
}
