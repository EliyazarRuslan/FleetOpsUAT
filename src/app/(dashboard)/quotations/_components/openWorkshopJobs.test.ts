import { describe, expect, it, vi } from 'vitest';
import { dedupeJobs, fetchAllOpenWorkshopJobs, jobReference } from './openWorkshopJobs';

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

describe('dedupeJobs', () => {
  it('keeps each workshop job once, first occurrence wins', () => {
    const jobs = [{ id: 'a', workshopName: 'X', status: 'ONGOING' }, { id: 'b', workshopName: 'Y', status: 'ONGOING' }, { id: 'a', workshopName: 'X2', status: 'ONGOING' }];
    expect(dedupeJobs(jobs).map((j) => `${j.id}:${j.workshopName}`)).toEqual(['a:X', 'b:Y']);
  });
});

describe('jobReference', () => {
  it('prefers the work order number', () => {
    expect(jobReference({ id: 'cmabc123xyz', workOrderNumber: ' 88231 ' })).toBe('WO 88231');
  });
  it('falls back to a short job id', () => {
    expect(jobReference({ id: 'cmabc123xyz', workOrderNumber: null })).toBe('Job …123XYZ');
  });
});

describe('fetchAllOpenWorkshopJobs dedupe', () => {
  it('drops a job that shifted onto the next page', async () => {
    const first = Array.from({ length: 200 }, (_, i) => ({ id: `a${i}` }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(page(first, 201))
      .mockResolvedValueOnce(page([{ id: 'a199' }], 201));
    const result = await fetchAllOpenWorkshopJobs(fetcher);
    expect(result.jobs).toHaveLength(200);
  });
});
