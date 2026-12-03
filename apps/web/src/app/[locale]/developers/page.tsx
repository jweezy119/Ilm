import type { Metadata } from 'next';
import { DevelopersClient } from './DevelopersClient';

export const metadata: Metadata = {
  title: 'Developer & Research API',
  description:
    'Query 46,464 sacred passages, cross-corpus silence verdicts, side-by-side alignments, 11 shared figures, and 4-script lexicons via Ilm JSON API.',
};

export default function DevelopersPage() {
  return <DevelopersClient />;
}
