import { describe, expect, it } from 'vitest';
import { bridgeModernConcept } from '../src/services/concept-bridge';

describe('Modern <-> Classical Concept Bridge', () => {
  it('bridges modern concepts to classical scriptural vocabulary', () => {
    const burnout = bridgeModernConcept('dealing with burnout at work');
    expect(burnout?.concept).toBe('burnout');
    expect(burnout?.terms).toContain('weary');
    expect(burnout?.terms).toContain('rest');

    const mindfulness = bridgeModernConcept('mindfulness and calm');
    expect(mindfulness?.concept).toBe('mindfulness');
    expect(mindfulness?.terms).toContain('heedful');
  });

  it('matches on word boundaries only and returns null for unrelated queries', () => {
    // "category" contains "ego" as a substring — must NOT trigger "ego"
    expect(bridgeModernConcept('category of books')).toBeNull();
    expect(bridgeModernConcept('abraham and isaac')).toBeNull();
    expect(bridgeModernConcept('')).toBeNull();
  });
});
