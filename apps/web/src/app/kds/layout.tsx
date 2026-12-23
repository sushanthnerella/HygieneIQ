'use client';
import { MeProvider } from '@/lib/me';
export default function L({ children }: { children: React.ReactNode }) { return <MeProvider allow={['kitchen', 'manager', 'owner']}>{children}</MeProvider>; }
