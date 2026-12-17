import type { Metadata } from 'next';
import { PricingClient } from './PricingClient';

export const metadata: Metadata = {
  title: 'Pricing — Ilm Scholar, Developer API & Study Packs',
  description:
    'Ilm reading and search stay free forever across 47,669 passages in 9 traditions. Ilm Scholar is $9/mo or $60/yr for sync, JSON backup, BibTeX/PDF exports, Reading Lenses, Saved Journeys, and 30 Savant deep-reads. The Developer API is $29/mo for 100,000 read-only + 50 Savant calls; a free developer tier includes 500 read-only + 3 Savant calls.',
};

export default function PricingPage() {
  return <PricingClient />;
}
