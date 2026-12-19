import { TEXT_IDS } from '@ilm/shared/constants';
import type { TextId } from '@ilm/shared';

/** Display labels for the eleven corpora, in UI order. */
export const TRADITION_LABELS: Record<TextId, string> = {
  quran: 'Quran',
  torah: 'Torah',
  talmud: 'Talmud',
  ot: 'Old Testament',
  nt: 'New Testament',
  enoch: '1 Enoch',
  bukhari: 'Sahih al-Bukhari',
  muslim: 'Sahih Muslim',
  gita: 'Bhagavad Gita',
  dhammapada: 'Dhammapada',
  tao: 'Tao Te Ching',
};

/** The OG grid is generated from the same enum as search and weighing. */
export const OG_TRADITIONS: ReadonlyArray<{ id: TextId; label: string }> = TEXT_IDS.map(
  (id) => ({ id, label: TRADITION_LABELS[id] }),
);