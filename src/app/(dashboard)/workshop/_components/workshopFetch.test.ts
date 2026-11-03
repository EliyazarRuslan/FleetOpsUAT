import { describe, expect, it, vi } from 'vitest';
import { fetchAllWorkshopJobs, workshopListUrl } from './workshopFetch';

const page = (ids: string[], total: number) =>
  new Response(JSON.stringify({ success: true, data: ids.map((id) => ({ id })), meta: { total } }));

describe('workshopListUrl', () => {
  it('asks for active jobs only without a search', () => {
    expect(workshopListUrl('', 1)).toBe('/api/workshop?page=1&limit=200');
  });
  it('includes completed jobs when searching', () => {
    expect(workshopListUrl('SNC 1', 3)).toBe('/api/workshop?page=3&limit=200&q=SNC+1&includeCompleted=1');
  });
});

describe('fetchAllWorkshopJobs', () => {
  it('pages until every job is loaded', async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `j${i}`);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(page(ids, 201))
      .mockResolvedValueOnce(page(['j200'], 201));
    const res = await fetchAllWorkshopJobs('', fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(res.jobs).toHaveLength(201);
    expect(res.truncated).toBe(false);
  });
  it('drops a job repeated across pages', async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `j${i}`);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(page(ids, 201))
      .mockResolvedValueOnce(page(['j199'], 201));
    const res = await fetchAllWorkshopJobs('', fetcher as unknown as typeof fetch);
    expect(res.jobs).toHaveLength(200);
  });
  it('throws the API error', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, error: 'Nope' }), { status: 403 }));
    await expect(fetchAllWorkshopJobs('', fetcher as unknown as typeof fetch)).rejects.toThrow('Nope');
  });
});
