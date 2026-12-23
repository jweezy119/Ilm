import type { Metadata } from 'next';
import { CORPUS_MANIFEST } from '@ilm/shared';
import { DevelopersClient } from './DevelopersClient';

const passages = CORPUS_MANIFEST.passagesCount.toLocaleString('en-US');
const traditions = CORPUS_MANIFEST.traditionsCount;
const texts = CORPUS_MANIFEST.textsCount;

export const metadata: Metadata = {
  title: 'Developer & Research API',
  description:
    `Query ${passages} sacred passages across ${texts} texts in ${traditions} traditions, cross-corpus silence verdicts, side-by-side alignments, 11 shared figures, and 4-script lexicons via Ilm JSON API. Includes a self-serve free developer key (500 read-only + 3 Savant calls/month) and a paid $29/mo tier (100,000 read-only + 50 Savant calls/month).`,
};

export default function DevelopersPage() {
  return <DevelopersClient />;
}
