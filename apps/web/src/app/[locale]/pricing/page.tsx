import type { Metadata } from 'next';
import { PricingClient } from './PricingClient';

export const metadata: Metadata = {
  title: 'Pricing — Ilm Scholar, Developer API & Study Packs',
  description:
    'Ilm reading and search stay free forever. Upgrade to Ilm Scholar ($7/mo) for cross-device workspace sync and BibTeX exports, or Developer API ($29/mo) for high-rate JSON access.',
};

export default function PricingPage() {
  return <PricingClient />;
}
