import type { MetadataRoute } from 'next';
/** Lets staff add HygieneIQ to the home screen. Opens on the login page, which goes on to the right place for each role. */
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'HygieneIQ Restaurant OS', short_name: 'HygieneIQ', start_url: '/login', display: 'standalone', background_color: '#f3f6f4', theme_color: '#17352b', icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }] };
}
