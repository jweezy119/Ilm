import type { Metadata } from 'next';
import { TrafficClient } from './TrafficClient';

export const metadata: Metadata = {
  title: 'Traffic Dashboard',
  description:
    'Aggregate request counts for the Ilm API and MCP tools, per day and per route or tool. Counts only, no prompts or identities.',
};

export default function TrafficPage() {
  return <TrafficClient />;
}
