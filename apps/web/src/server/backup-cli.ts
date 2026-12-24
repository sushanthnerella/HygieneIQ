/** tsx src/server/backup-cli.ts create [folder] | restore <file> */
import path from 'node:path';
import { createBackup, restoreBackup } from './backup';
import { prisma } from './db';
import { env } from './env';

const [cmd, arg] = process.argv.slice(2);
(async () => {
  if (cmd === 'create') console.log(`Backup written: ${await createBackup(arg || path.join(env.dataDir, 'backups'))}`);
  else if (cmd === 'restore' && arg) console.log(`Restored. The data that was here before is in ${await restoreBackup(arg)}`);
  else throw new Error('Use: create [folder], or restore <file>');
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
