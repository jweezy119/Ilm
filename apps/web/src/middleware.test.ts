import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The redirect under test returns before the locale middleware runs, and the
// real one resolves `next/server` from a hoisted path that does not exist in
// this test environment.
vi.mock('next-intl/middleware', () => ({
  default: () => () => new Response(null),
}));

import middleware from './middleware';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('canonical host', () => {
  it('permanently redirects www to the apex, keeping path and query', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://yadailm.org');
    const response = middleware(new NextRequest('https://www.yadailm.org/en/passage/quran/2/1/255?x=1'));

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://yadailm.org/en/passage/quran/2/1/255?x=1');
  });

  it('does not redirect the apex itself', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://yadailm.org');
    const response = middleware(new NextRequest('https://yadailm.org/en'));

    expect(response.headers.get('location')).toBeNull();
  });
});
