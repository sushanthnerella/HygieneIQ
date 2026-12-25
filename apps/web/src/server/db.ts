import { Prisma, PrismaClient } from '@prisma/client';

const g = globalThis as unknown as { __hiqPrisma?: PrismaClient };

export const isPostgres = () => /^postgres/.test(process.env.DATABASE_URL ?? '');

function create(): PrismaClient {
  // `next build` imports this file without a database; the server refuses to start without one (instrumentation.ts).
  const url = process.env.DATABASE_URL || 'file:/nonexistent/app.db';
  // SQLite allows one writer. A single connection makes transactions queue instead of failing with SQLITE_BUSY.
  const sqlite = url.startsWith('file:');
  const full = sqlite ? `${url}${url.includes('?') ? '&' : '?'}connection_limit=1&pool_timeout=30` : url;
  return new PrismaClient({ datasources: { db: { url: full } } });
}
/** Unscoped client: only for auth, provisioning, jobs that iterate tenants, and token lookups. */
export const prisma: PrismaClient = (g.__hiqPrisma ??= create());

export type Db = Prisma.TransactionClient;

const fieldsOf = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, new Set(m.fields.map((f) => f.name))]));

/**
 * Tenant-scoped client. Every read, update and delete gets `outletId` added to its filter and every
 * create gets it forced into its data, so a forgotten filter cannot leak another restaurant's rows.
 */
export function scopedDb(outletId: string): PrismaClient {
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const a = args as Record<string, unknown>;
          if (model === 'Outlet') a.where = { ...(a.where as object), id: outletId };
          else if (fieldsOf.get(model)!.has('outletId')) {
            if (operation === 'create') a.data = { ...(a.data as object), outletId };
            else if (operation === 'createMany' || operation === 'createManyAndReturn') {
              const d = a.data as object | object[];
              a.data = (Array.isArray(d) ? d : [d]).map((r) => ({ ...r, outletId }));
            } else {
              a.where = { ...(a.where as object), outletId };
              if (operation === 'upsert') a.create = { ...(a.create as object), outletId };
              if (a.data && 'outletId' in (a.data as object)) (a.data as Record<string, unknown>).outletId = outletId;
            }
          }
          return query(a as typeof args);
        },
      },
    },
  }) as unknown as PrismaClient;
}
