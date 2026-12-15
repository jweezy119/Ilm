import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, clearApiReadCache } from './api';

function jsonResponse(data: unknown, status = 200) {
  return new Response(
    JSON.stringify(
      status < 400
        ? { success: true, data }
        : { success: false, error: { code: 'UNAVAILABLE', message: 'temporarily down' } }
    ),
    { status, headers: { 'content-type': 'application/json' } }
  );
}

describe('api client retries through a rolling deploy', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    clearApiReadCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('retries an idempotent GET after gateway errors', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(null, 503))
      .mockResolvedValueOnce(jsonResponse(null, 502))
      .mockResolvedValueOnce(jsonResponse({ id: 'p1' }));

    await expect(api.passage('p1')).resolves.toEqual({ id: 'p1' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after the bounded number of attempts', async () => {
    fetchMock.mockResolvedValue(jsonResponse(null, 503));

    await expect(api.passage('p1')).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a POST, which may have side effects', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(null, 503));

    await expect(api.search({ query: 'mercy' })).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
