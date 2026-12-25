export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. See .env.example.');
  const { env } = await import('./server/env');
  void env.secret; // fail at start, not on the first request
  const { startTracing } = await import('./server/tracing');
  await startTracing();
  const { recordPeers } = await import('./server/client-ip');
  recordPeers();
  const { startWorker } = await import('./server/worker');
  startWorker();
}
