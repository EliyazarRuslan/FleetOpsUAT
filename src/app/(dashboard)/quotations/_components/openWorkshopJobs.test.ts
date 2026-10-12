import { describe, expect, it, vi } from 'vitest';
import { fetchAllOpenWorkshopJobs } from './openWorkshopJobs';

function page(data: { id: string }[], total: number) {
  return new Response(JSON.stringify({ success: true, data, meta: { total, page: 1, limit: 200 } }), { status: 200 });
}

describe('fetchAllOpenWorkshopJobs', () => {
  it('pages through every open job instead of stopping at the first 200', async () => {
    const first = Array.from({ length: 200 }, (_, i) => ({ id: `a${i}` }));
    const second = Array.from({ length: 57 }, (_, i) => ({ id: `b${i}` }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(page(first, 257))
      .mockResolvedValueOnce(page(second, 257));
    const result = await fetchAllOpenWorkshopJobs(fetcher);
    expect(result.jobs).toHaveLength(257);
    expect(result.total).toBe(257);
    expect(fetcher).toHaveBeenNthCalledWith(1, '/api/workshop?page=1&limit=200');
    expect(fetcher).toHaveBeenNthCalledWith(2, '/api/workshop?page=2&limit=200');
  });

  it('stops on a short page even if the total is stale', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page([{ id: 'x' }], 999));
    const result = await fetchAllOpenWorkshopJobs(fetcher);
    expect(result.jobs).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('throws on an HTTP error so the modal can show it', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(fetchAllOpenWorkshopJobs(fetcher)).rejects.toThrow('HTTP 500');
  });
});
