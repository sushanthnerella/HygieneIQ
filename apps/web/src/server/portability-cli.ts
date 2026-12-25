/**
 *   tsx src/server/portability-cli.ts export <outletId|only> <file>
 *   tsx src/server/portability-cli.ts import <file>
 *   tsx src/server/portability-cli.ts create "<restaurant>" "<owner>" <phone> [--sample]
 *   tsx src/server/portability-cli.ts platform-admin <phone> "<name>" | login-code <phone> | reset-password <email> | count | fingerprint
 * The passphrase comes from BUNDLE_PASSPHRASE, so it does not show up in the process list.
 */
import fs from 'node:fs/promises';
import './modules';
import { ctxFor } from './ctx';
import { prisma } from './db';
import { hashSecret, randomToken } from './crypto';
import { createOtp, hashRecovery, newRecoveryCode, zEmail } from './modules/auth';
import { provisionOutlet } from './modules/provision';
import { exportBundle, fingerprint, importBundle } from './portability';
import { seedMenuAndTables } from './seed';
import { zPhone } from './validate';

async function main() {
  const [cmd, ...a] = process.argv.slice(2), pass = process.env.BUNDLE_PASSPHRASE ?? '';
  const only = async () => (await prisma.outlet.findFirstOrThrow()).id;
  if (cmd === 'export') { if (pass.length < 10) throw new Error('Set BUNDLE_PASSPHRASE to at least 10 characters'); await fs.writeFile(a[1], await exportBundle(a[0] === 'only' ? await only() : a[0], pass), { mode: 0o600 }); console.log(`Wrote ${a[1]}`); }
  else if (cmd === 'import') { const r = await importBundle(await fs.readFile(a[0]), pass); console.log(`Imported ${r.name}: ${r.rows} records`); }
  else if (cmd === 'create') {
    const { outlet } = await provisionOutlet({ restaurantName: a[0], ownerName: a[1], ownerPhone: zPhone.parse(a[2]) });
    if (a.includes('--sample')) { await seedMenuAndTables(await ctxFor(outlet.id)); await prisma.outlet.update({ where: { id: outlet.id }, data: { setupComplete: true } }); }
    console.log(`Created ${outlet.name}`);
  } else if (cmd === 'platform-admin') {
    const phone = zPhone.parse(a[0]);
    await prisma.user.upsert({ where: { phone }, update: { isPlatformAdmin: true }, create: { phone, name: a[1], isPlatformAdmin: true } });
    console.log(`${a[1]} can now open /platform`);
  } else if (cmd === 'login-code') console.log(`Login code for ${a[0]}: ${await createOtp(zPhone.parse(a[0]))} (10 minutes)`);
  else if (cmd === 'reset-password') {
    const password = randomToken(9), recovery = newRecoveryCode();
    const user = await prisma.user.update({ where: { email: zEmail.parse(a[0]) }, data: { passwordHash: await hashSecret(password), recoveryHash: await hashRecovery(recovery) } });
    await prisma.authSession.deleteMany({ where: { userId: user.id } });
    console.log(`New password: ${password}\nNew recovery code: ${recovery}\nCheck that you are talking to ${user.name} before you give these out. Ask them to change the password under Settings.`);
  } else if (cmd === 'count') console.log(`outlets: ${await prisma.outlet.count()}`);
  else if (cmd === 'fingerprint') console.log(JSON.stringify(await fingerprint(process.env.FINGERPRINT_OUTLET || (await only()))));
  else throw new Error('Use: export, import, create, platform-admin, login-code, count or fingerprint');
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
