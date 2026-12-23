import { randomToken } from '../crypto';
import { ctxFor, type Ctx } from '../ctx';
import { prisma } from '../db';
import { env } from '../env';
import { ApiError } from '../errors';
import { featureSchema, settingsSchema } from '../settings';

type Hook = (c: Ctx) => Promise<void>;
const hooks: Hook[] = [];
/** Modules add their starting records here (leave types, checklists, message templates). */
export const onProvision = (h: Hook) => void hooks.push(h);

export interface ProvisionInput { restaurantName: string; ownerName: string; ownerPhone: string; isDemo?: boolean; }

export async function provisionOutlet(i: ProvisionInput) {
  if (env.mode === 'onprem' && (await prisma.outlet.count()) > 0) throw new ApiError(403, 'This local install already has a restaurant', 'single_tenant');
  const { outlet, user } = await prisma.$transaction(async (tx) => {
    const org = await tx.organisation.create({ data: { name: i.restaurantName } });
    const outlet = await tx.outlet.create({
      data: { organisationId: org.id, name: i.restaurantName, qrSecret: randomToken(32), settings: settingsSchema.parse({}), features: featureSchema.parse({}), isDemo: i.isDemo ?? false },
    });
    const user = await tx.user.upsert({ where: { phone: i.ownerPhone }, update: {}, create: { name: i.ownerName, phone: i.ownerPhone } });
    await tx.membership.create({ data: { userId: user.id, outletId: outlet.id, role: 'owner' } });
    return { outlet, user };
  });
  const c = await ctxFor(outlet.id);
  for (const h of hooks) await c.tx(h);
  return { outlet, user };
}
