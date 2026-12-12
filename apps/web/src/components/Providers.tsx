'use client';

import dynamic from 'next/dynamic';
import { ThemeProvider } from './ThemeProvider';
import { PodcastProvider } from './PodcastContext';
import { RouteProgressBar } from './RouteProgressBar';

// Heavy floating islands — never needed on initial HTML paint, so hydrate lazily.
const CompareTray = dynamic(() => import('./CompareTray').then((m) => m.CompareTray), { ssr: false });
const GlobalPodcastPlayer = dynamic(
  () => import('./GlobalPodcastPlayer').then((m) => m.GlobalPodcastPlayer),
  { ssr: false }
);
const GlobalAiSidebar = dynamic(
  () => import('./GlobalAiSidebar').then((m) => m.GlobalAiSidebar),
  { ssr: false }
);

/**
 * Client boundary for the app shell.
 *
 * ThemeProvider reads localStorage and matchMedia, so it cannot run on the
 * server. Keeping it here means the root layout can stay a server component.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <PodcastProvider>
        <RouteProgressBar />
        {children}
        <CompareTray />
        <GlobalPodcastPlayer />
        <GlobalAiSidebar />
      </PodcastProvider>
    </ThemeProvider>
  );
}
