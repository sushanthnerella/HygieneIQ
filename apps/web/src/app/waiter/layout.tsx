'use client';
import { MeProvider } from '@/lib/me';
export default function L({ children }: { children: React.ReactNode }) { return <MeProvider allow={['waiter', 'manager', 'owner', 'cashier']}>{children}</MeProvider>; }
