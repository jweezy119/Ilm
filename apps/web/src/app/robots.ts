import type { MetadataRoute } from 'next';
import { getSiteOrigin } from '@/lib/site';

const ORIGIN = getSiteOrigin();

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/embed/',
          '/ops',
          '/en/ops',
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
