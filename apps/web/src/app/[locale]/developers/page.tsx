import type { Metadata } from 'next';
import { DevelopersClient } from './DevelopersClient';

export const metadata: Metadata = {
  title: 'Developer & Research API',
  description:
    'Query 47,669 sacred passages across 9 traditions, cross-corpus silence verdicts, side-by-side alignments, 11 shared figures, and 4-script lexicons via Ilm JSON API. Includes a self-serve free developer key (500 calls/month) and a paid $29/mo tier (100,000 calls/month).',
};

export default function DevelopersPage() {
  return <DevelopersClient />;
}
