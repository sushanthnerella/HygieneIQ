import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/anek-latin';
import '@fontsource-variable/anek-devanagari';
import '@fontsource-variable/anek-telugu';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = { title: 'HygieneIQ Restaurant OS', description: 'Orders, billing, stock, staff and compliance for one restaurant.', manifest: '/manifest.webmanifest' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#17352b' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Providers>{children}</Providers></body></html>;
}
