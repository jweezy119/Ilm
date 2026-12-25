import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecommendationRequest, RecommendationResponse } from '@ilm/shared';
import {
  cachedRecommendation,
  clearRecommendationCacheForTests,
  generateRecommendations,
  normalizeRecommendationLocale,
  recommendationCacheKey,
} from '../src/services/recommendation';

beforeEach(() => {
  clearRecommendationCacheForTests();
});

const weights = {
  thematic: 0.4,
  linguistic: 0.2,
  historical: 0.2,
  narrative: 0.1,
  theological: 0.1,
};

function request(overrides: Partial<RecommendationRequest> = {}): RecommendationRequest {
  return {
    passageId: 'passage-1',
    passageKey: 'quran:1:1',
    locale: 'en',
    weights,
    limit: 10,
    excludeSameBook: false,
    minScore: 0.15,
    ...overrides,
  };
}

describe('recommendation response cache key', () => {
  it('includes the source passageKey and locale so language changes miss', () => {
    expect(recommendationCacheKey(request({ locale: 'ar' }))).not.toBe(
      recommendationCacheKey(request({ locale: 'en' }))
    );
    expect(recommendationCacheKey(request({ passageKey: 'quran:2:255' }))).not.toBe(
      recommendationCacheKey(request({ passageKey: 'quran:1:1' }))
    );
  });

  it('keys identical requests identically so a repeat is a cache hit', () => {
    expect(recommendationCacheKey(request())).toBe(recommendationCacheKey(request()));
  });

  it('does not let a different passageId collide when a passageKey is present', () => {
    expect(recommendationCacheKey(request({ passageId: 'other-id' }))).toBe(
      recommendationCacheKey(request())
    );
  });

  it('normalizes default and region-only locale suffixes without creating misses', () => {
    expect(normalizeRecommendationLocale(undefined)).toBe('en');
    expect(normalizeRecommendationLocale('EN-US')).toBe('en');
    expect(normalizeRecommendationLocale('ar-EG')).toBe('ar');
    expect(recommendationCacheKey(request({ locale: undefined }))).toBe(
      recommendationCacheKey(request({ locale: 'en' }))
    );
    expect(recommendationCacheKey(request({ locale: 'en-US' }))).toBe(
      recommendationCacheKey(request({ locale: 'en' }))
    );
    expect(recommendationCacheKey(request({ locale: 'ar' }))).not.toBe(
      recommendationCacheKey(request({ locale: 'en' }))
    );
  });

  it('serves the second identical request from cache and skips the compute/Jev ledger path', async () => {
    const compute = vi.fn(async () => ({ source: 'jev', cached: false }));
    const key = recommendationCacheKey(request());
    const ledger: string[] = [];

    const first = await cachedRecommendation(key, async () => {
      ledger.push('jev');
      return compute();
    });
    const second = await cachedRecommendation(key, async () => {
      ledger.push('jev');
      return compute();
    });

    expect(first).toBe(second);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(ledger).toEqual(['jev']);
    expect(recommendationCacheKey(request({ locale: 'ar' }))).not.toBe(key);
  });

  it('uses generateRecommendations as the service-level E2E: second hit skips compute/Jev, locale misses', async () => {
    const compute = vi.fn(async () => ({ source: 'jev' }) as RecommendationResponse);
    const first = await generateRecommendations(request(), compute);
    const second = await generateRecommendations(request(), compute);

    expect(first).toBe(second);
    expect(compute).toHaveBeenCalledTimes(1);

    await generateRecommendations(request({ locale: 'ar' }), compute);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(compute).toHaveBeenLastCalledWith(
      expect.objectContaining({ locale: 'ar' })
    );
  });
});