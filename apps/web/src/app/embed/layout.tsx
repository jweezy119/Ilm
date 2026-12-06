import type { Metadata, Viewport } from 'next';
import '../globals.css';

/**
 * Root layout for the embeddable widgets.
 *
 * Deliberately separate from the [locale] tree: an iframe should carry the
 * widget and nothing else, with no site shell, no locale prefix, and no
 * navigation. It is also the only subtree the middleware lets be framed.
 */
export const metadata: Metadata = {
  title: 'Ilm widget',
  // An embed on someone else's page should not compete with that page in search.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[hsl(var(--background))] text-[hsl(var(--foreground))] antialiased">
        {children}
      </body>
    </html>
  );
}
