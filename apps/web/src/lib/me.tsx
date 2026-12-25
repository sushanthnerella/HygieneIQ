'use client';
import { createContext, useContext, useEffect } from 'react';
import { ErrorNote, Loading } from '@/components/ui';
import { HttpError, useApi } from './client';

export const homeFor = (role: string | null) => (role === 'waiter' ? '/waiter' : role === 'kitchen' ? '/kds' : role === 'platform' ? '/platform' : role === 'consultant' ? '/app/compliance' : '/app');

export interface Me {
  user: { id: string; name: string; phone: string | null; email: string | null; locale: string; isPlatformAdmin: boolean; hasPassword: boolean; hasRecovery: boolean };
  role: 'owner' | 'manager' | 'cashier' | 'waiter' | 'kitchen' | 'consultant' | null; staffId: string | null; hasPin: boolean;
  outlet: { id: string; name: string; isDemo: boolean; setupComplete: boolean; features: Record<string, boolean>; timezone: string; clockOffsetMs: number } | null;
  outlets: { id: string; name: string; role: string }[]; mode: 'cloud' | 'onprem'; demo: boolean;
}
const Ctx = createContext<{ me: Me; reload(): void } | null>(null);
/** Loads the signed-in person; sends everyone else to the login page. */
export function MeProvider({ children, allow }: { children: React.ReactNode; allow?: string[] }) {
  const q = useApi<Me>('/me', 'clock');
  const err = q.error as HttpError | undefined;
  const wrong = q.data && allow && !allow.includes(q.data.role ?? '');
  useEffect(() => {
    if (err?.status === 401) location.href = '/login';
    else if (wrong) location.href = homeFor(q.data!.role);
  }, [err, wrong, q.data]);
  if (!q.data || wrong) return err && err.status !== 401 ? <div className="p-6"><ErrorNote error={err} retry={q.reload} /></div> : <Loading />;
  return <Ctx.Provider value={{ me: q.data, reload: q.reload }}>{children}</Ctx.Provider>;
}
export const useMe = () => useContext(Ctx)!.me;
export const useReloadMe = () => useContext(Ctx)!.reload;
