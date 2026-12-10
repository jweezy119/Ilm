import type { MetadataRoute } from 'next';

const ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || 'https://ilm.pabandi.com').replace(/\/+$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/embed/',
          '/en/admin',
          '/ar/admin',
          '/he/admin',
          '/en/offline',
          '/ar/offline',
          '/he/offline',
          '/en/settings',
          '/ar/settings',
          '/he/settings',
        ],
      },
    ],
    sitemap: `${ORIGIN}/sitemap.xml`,
  };
}
