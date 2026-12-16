/**
 * The one origin the app advertises.
 *
 * NEXT_PUBLIC_SITE_URL is inlined at build time. Everything that writes an
 * absolute URL -- canonical links, hreflang, JSON-LD, sitemap, share text,
 * BibTeX, OpenGraph cards -- reads it from here, so changing the domain is one
 * value rather than a hunt for hardcoded hosts.
 *
 * The fallback is the production origin. A deployment that forgets the variable
 * should advertise the domain it actually serves rather than localhost, and a
 * developer running locally sets NEXT_PUBLIC_SITE_URL=http://localhost:3000.
 */
export function getSiteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://yadailm.org').replace(/\/+$/, '');
}

/** The host alone, for places that print a domain rather than link to one. */
export function getSiteHost(): string {
  try {
    return new URL(getSiteOrigin()).host;
  } catch {
    return 'yadailm.org';
  }
}
