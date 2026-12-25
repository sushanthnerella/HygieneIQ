/** One JSON line per event, so logs can be searched by route, request or restaurant. Never put names, phone numbers, tokens or full URLs in the fields. */
type Level = 'info' | 'warn' | 'error';
const quiet = () => process.env.NODE_ENV === 'test' && !process.env.LOG_TEST;

function line(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  if (quiet() && level !== 'error') return;
  const { err, ...rest } = fields;
  const e = err instanceof Error ? { err: err.message, stack: err.stack?.split('\n').slice(1, 6).map((s) => s.trim()) } : err === undefined ? {} : { err: String(err) };
  (level === 'error' ? console.error : console.log)(JSON.stringify({ time: new Date().toISOString(), level, msg, ...rest, ...e }));
}
export const log = {
  info: (msg: string, fields?: Record<string, unknown>) => line('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => line('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => line('error', msg, fields),
};
