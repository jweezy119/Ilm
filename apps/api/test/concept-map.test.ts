import { describe, expect, it } from 'vitest';
import {
  CONCEPT_MAP_VERSION,
  conceptMatches,
  conceptualExpansionForQuery,
  hasConceptualAnchor,
} from '../src/services/concept-map';

describe('concept map', () => {
  it('is versioned and deterministic', () => {
    expect(CONCEPT_MAP_VERSION).toMatch(/^concept-map-v\d+$/);
    const first = conceptualExpansionForQuery('dharma');
    const second = conceptualExpansionForQuery('dharma');
    expect(first.version).toBe(CONCEPT_MAP_VERSION);
    expect(first.terms).toEqual(second.terms);
    expect(first.matches.map((match) => match.concept)).toEqual(
      second.matches.map((match) => match.concept)
    );
  });

  it('maps dharma/dhamma to duty and righteousness', () => {
    expect(conceptualExpansionForQuery('dharma').terms).toEqual(
      expect.arrayContaining(['dhamma', 'duty', 'righteousness'])
    );
    expect(conceptualExpansionForQuery('dhamma').terms).toEqual(
      expect.arrayContaining(['dharma', 'duty', 'righteousness'])
    );
    expect(conceptMatches('dharma').some((match) => match.concept === 'dharma')).toBe(true);
    expect(conceptMatches('dhamma').some((match) => match.concept === 'dharma')).toBe(true);
  });

  it('maps compassion/mercy and the Arabic/Hebrew script forms', () => {
    for (const query of ['compassion', 'mercy', 'raḥma', 'karuṇā', 'eleos']) {
      expect(hasConceptualAnchor(query), query).toBe(true);
      expect(conceptualExpansionForQuery(query).terms).toEqual(
        expect.arrayContaining(['compassion', 'mercy'])
      );
    }
    expect(conceptualExpansionForQuery('רחמים').terms).toEqual(
      expect.arrayContaining(['mercy', 'compassion'])
    );
    expect(conceptualExpansionForQuery('رحمة').terms).toEqual(
      expect.arrayContaining(['mercy', 'compassion'])
    );
  });

  it('does not expand unrelated words or substrings', () => {
    expect(hasConceptualAnchor('Ohio tax rates')).toBe(false);
    expect(hasConceptualAnchor('reincarnation')).toBe(false);
    expect(hasConceptualAnchor('nation')).toBe(false);
  });
});