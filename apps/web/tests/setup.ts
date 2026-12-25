import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const dir = path.join(process.env.HIQ_TEST_DIR!, randomUUID());
fs.mkdirSync(dir, { recursive: true });
fs.copyFileSync(path.join(process.env.HIQ_TEST_DIR!, 'template.db'), path.join(dir, 'app.db'));
// TEST_POSTGRES_URL runs the same tests on Postgres (after scripts/postgres-schema.sh, with vitest --no-file-parallelism).
process.env.DATABASE_URL = process.env.TEST_POSTGRES_URL || `file:${path.join(dir, 'app.db')}`;
process.env.DATA_DIR = dir;
process.env.APP_SECRET = 'test-secret-test-secret-test-secret';
process.env.AI_PROVIDER = 'fallback';
process.env.DEPLOYMENT_MODE = 'cloud';
process.env.PUBLIC_URL = 'http://localhost:3000';
process.env.VISION_SHARED_SECRET = 'vision-test-secret';
// REDIS_URL runs the same tests with shared state, as on several servers. Each file starts clean, or their logins would share one limit.
if (process.env.REDIS_URL) { const { default: Redis } = await import('ioredis'); const r = new Redis(process.env.REDIS_URL); await r.flushall(); r.disconnect(); }
