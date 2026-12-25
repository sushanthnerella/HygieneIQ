import path from 'node:path';
import { defineConfig } from '@playwright/test';

const dir = process.env.E2E_DIR || '/tmp/hiq-e2e';
const port = Number(process.env.E2E_PORT || 3100);
const env = {
  DATABASE_URL: `file:${path.join(dir, 'app.db')}`, DATA_DIR: dir, APP_SECRET: 'e2e-secret-e2e-secret-e2e-secret-e2e', DEMO_MODE: process.env.E2E_REAL ? '0' : '1', AI_PROVIDER: 'fallback', DEPLOYMENT_MODE: 'cloud',
  PUBLIC_URL: `http://localhost:${port}`, VISION_SHARED_SECRET: 'e2e-vision', VISION_URL: `http://127.0.0.1:${port + 5000}`,
};
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 8000 },
  workers: 1, // the specs share one demo restaurant
  reporter: [['list']],
  use: { baseURL: `http://localhost:${port}`, locale: 'en-IN', timezoneId: 'Asia/Kolkata', trace: 'off' },
  webServer: [{
    command: `rm -rf ${dir} && mkdir -p ${dir} && npx prisma migrate deploy && ${process.env.E2E_REAL ? 'true' : 'npx tsx src/server/seed/cli.ts'} && npx next start -p ${port}`,
    url: `http://localhost:${port}/api/health`, timeout: 120_000, env, reuseExistingServer: false, stdout: 'ignore', stderr: 'pipe',
  }, ...(process.env.E2E_VISION ? [{
    // The real vision service, reading its rendered demo cameras.
    command: `${process.env.VISION_PYTHON} -m uvicorn app.main:app --port ${port + 5000} --log-level warning`, cwd: '../../services/vision',
    url: `http://127.0.0.1:${port + 5000}/health`, timeout: 60_000, reuseExistingServer: false, stdout: 'ignore' as const, stderr: 'pipe' as const,
    env: { VISION_SHARED_SECRET: 'e2e-vision', WEB_URL: `http://localhost:${port}`, AI_PROVIDER: 'fallback' },
  }] : [])],
});
