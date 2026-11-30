import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, clearApiReadCache } from './api';

function jsonResponse(data: unknown) {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('api client read cache & deduplication', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearApiReadCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deduplicates concurrent identical GET requests and serves repeat reads from cache', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ topics: [] })));

    const [a, b] = await Promise.all([api.topics(), api.topics()]);
    expect(a.topics).toEqual([]);
    expect(b.topics).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Subsequent call within TTL hits the cache without calling fetch again.
    await api.topics();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('invalidates cached journeyGraph immediately on journey mutations', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return Promise.resolve(jsonResponse({ note: 'updated' }));
      return Promise.resolve(jsonResponse({ graph: { journey: { id: 'j-1' }, nodes: [], edges: [], suggested: [] } }));
    });

    await api.journeyGraph('j-1');
    await api.journeyGraph('j-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await api.saveJourneyNote('j-1', 'quran:1:1:1', 'updated');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Next read must refetch because saveJourneyNote invalidated the cache.
    await api.journeyGraph('j-1');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
