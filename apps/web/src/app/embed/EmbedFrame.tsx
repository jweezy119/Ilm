import type { ReactNode } from 'react';

/** The shared chrome of every widget: content above, provenance below. */
export function EmbedFrame({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col gap-3 p-4">
      {children}
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-[11px] text-fg-faint">
        <span>Ilm · primary sources, no generated commentary</span>
        <a
          href="https://ilm.pabandi.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:underline"
        >
          ilm.pabandi.com ↗
        </a>
      </footer>
    </main>
  );
}
