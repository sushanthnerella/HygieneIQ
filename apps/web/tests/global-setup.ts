import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Runs the real migrations once into a template DB; each test file copies it. */
export default function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hiq-test-'));
  const file = path.join(dir, 'template.db');
  if (process.env.TEST_POSTGRES_URL) fs.writeFileSync(file, '');
  else execFileSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: `file:${file}` }, stdio: 'pipe' });
  process.env.HIQ_TEST_DIR = dir;
  return () => fs.rmSync(dir, { recursive: true, force: true });
}
