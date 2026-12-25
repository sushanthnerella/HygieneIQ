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

/** The owner is found by phone, or named by `ownerId`, or made new from an email and password (`owner`). */
export interface ProvisionInput {
  restaurantName: string; ownerName: string; ownerPhone?: string; ownerId?: string; organisationId?: string; phone?: string; isDemo?: boolean;
  owner?: { email: string; passwordHash: string; recoveryHash: string };
}

export async function provisionOutlet(i: ProvisionInput) {
  if (env.mode === 'onprem' && (await prisma.outlet.count()) > 0) throw new ApiError(403, 'This local install already has a restaurant', 'single_tenant');
  const { outlet, user } = await prisma.$transaction(async (tx) => {
    const organisationId = i.organisationId ?? (await tx.organisation.create({ data: { name: i.restaurantName } })).id;
    const outlet = await tx.outlet.create({
      data: { organisationId, name: i.restaurantName, phone: i.phone ?? '', qrSecret: randomToken(32), settings: settingsSchema.parse({}), features: featureSchema.parse({}), isDemo: i.isDemo ?? false },
    });
    const user = i.ownerId ? await tx.user.findUniqueOrThrow({ where: { id: i.ownerId } })
      : i.owner ? await tx.user.create({ data: { name: i.ownerName, ...i.owner } })
        : await tx.user.upsert({ where: { phone: i.ownerPhone! }, update: {}, create: { name: i.ownerName, phone: i.ownerPhone! } });
    await tx.membership.create({ data: { userId: user.id, outletId: outlet.id, role: 'owner' } });
    return { outlet, user };
  });
  const c = await ctxFor(outlet.id);
  for (const h of hooks) await c.tx(h);
  return { outlet, user };
}
