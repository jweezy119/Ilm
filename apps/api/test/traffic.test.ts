import { describe, expect, it } from 'vitest';
import { dayKey, summarizeTraffic } from '../src/services/traffic';

const NOW = new Date('2026-12-05T12:00:00Z');

describe('dayKey', () => {
  it('buckets by UTC calendar day', () => {
    expect(dayKey(new Date('2026-12-05T00:00:01Z'))).toBe('2026-12-05');
    expect(dayKey(new Date('2026-12-05T23:59:59Z'))).toBe('2026-12-05');
  });
});

describe('summarizeTraffic', () => {
  it('fills every day in the window, including empty ones', () => {
    const stats = summarizeTraffic(
      [{ day: '2026-12-05', surface: 'mcp', name: 'ilm_search_passages', calls: 2, errors: 0, totalMs: 20 }],
      3,
      NOW
    );

    expect(stats.byDay.map((day) => day.day)).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
    expect(stats.byDay[1].calls).toBe(0);
    expect(stats.totals.calls).toBe(2);
    expect(stats.totals.mcpCalls).toBe(2);
    expect(stats.totals.apiCalls).toBe(0);
  });

  it('ignores rows older than the window', () => {
    const stats = summarizeTraffic(
      [
        { day: '2026-11-01', surface: 'api', name: '/api/search', calls: 99, errors: 0, totalMs: 99 },
        { day: '2026-12-05', surface: 'api', name: '/api/search', calls: 1, errors: 0, totalMs: 5 },
      ],
      7,
      NOW
    );

    expect(stats.totals.calls).toBe(1);
    expect(stats.api).toEqual([{ name: '/api/search', calls: 1, errors: 0, avgMs: 5 }]);
  });

  it('groups by name and reports average latency', () => {
    const stats = summarizeTraffic(
      [
        { day: '2026-12-04', surface: 'mcp', name: 'ilm_weigh', calls: 2, errors: 1, totalMs: 40 },
        { day: '2026-12-05', surface: 'mcp', name: 'ilm_weigh', calls: 2, errors: 0, totalMs: 20 },
      ],
      7,
      NOW
    );

    expect(stats.mcp).toEqual([{ name: 'ilm_weigh', calls: 4, errors: 1, avgMs: 15 }]);
    expect(stats.totals.errors).toBe(1);
  });
});
