import type { Metadata } from 'next';
import { FiguresClient } from './FiguresClient';

export const metadata: Metadata = {
  title: 'Figures Across Traditions',
  description:
    'Explore Abraham, Moses, Jesus, Mary, Noah, David, Joseph, Solomon, Gabriel, and Enoch across the Quran, Torah, Talmud, Testaments, and Enoch — with original script forms and primary-source citations.',
};

export default function FiguresPage() {
  return <FiguresClient />;
}
