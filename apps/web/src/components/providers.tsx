'use client';
import { I18n } from '@/lib/i18n';
import { Toaster } from './ui';
export function Providers({ children }: { children: React.ReactNode }) { return <I18n><Toaster>{children}</Toaster></I18n>; }
