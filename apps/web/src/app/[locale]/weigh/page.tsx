import type { Metadata } from 'next';
import { WeighClient } from './WeighClient';

export const metadata: Metadata = {
  title: 'Weigh a Claim Against the Scriptures',
  description:
    'Type a statement or question and see, tradition by tradition, which passages support it, which oppose it, and where the texts are silent. Passage keys and calibrated scores only, no generated commentary.',
};

export default function WeighPage() {
  return <WeighClient />;
}
