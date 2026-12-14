import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), previewInvoice: vi.fn() }));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/server/limoInvoice/service', () => ({ previewInvoice: m.previewInvoice }));

import { GET } from './route';

const JOB_ID = '6f1c2f7e-5b0a-4d53-9a53-1f0a8f3f2b11';
const PREVIEW = { mode: 'mock', unavailable: null, jobCode: 'L7P0AAH', lines: [{ description: 'Base fare', amount: '487.50' }], total: '487.50', blockers: [], invoice: null, chargesChanged: false };

const get = (query: string) => new NextRequest(`http://localhost/api/limousine/mx-invoices/preview${query}`);

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 7 });
  m.previewInvoice.mockResolvedValue(PREVIEW);
});

describe('GET /api/limousine/mx-invoices/preview', () => {
  it('rejects a caller who is not logged in', async () => {
    m.getUserFromRequest.mockResolvedValue(null);
    const res = await GET(get(`?kind=LIMOUSINE&jobId=${JOB_ID}`));
    expect(res.status).toBe(401);
    expect(m.previewInvoice).not.toHaveBeenCalled();
  });

  it('returns the preview of the job', async () => {
    const res = await GET(get(`?kind=CHAUFFEUR&jobId=${JOB_ID}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: PREVIEW });
    expect(m.previewInvoice).toHaveBeenCalledWith('CHAUFFEUR', JOB_ID);
  });

  it.each([
    ['no query', ''],
    ['an unknown kind', `?kind=RENTAL&jobId=${JOB_ID}`],
    ['a job id that is not a uuid', '?kind=LIMOUSINE&jobId=1%20OR%201=1'],
  ])('answers 404 for %s without reading anything', async (_name, query) => {
    const res = await GET(get(query));
    expect(res.status).toBe(404);
    expect(m.previewInvoice).not.toHaveBeenCalled();
  });

  it('answers 404 for a job that does not exist', async () => {
    m.previewInvoice.mockResolvedValue(null);
    const res = await GET(get(`?kind=LIMOUSINE&jobId=${JOB_ID}`));
    expect(res.status).toBe(404);
  });

  it('hides an unexpected error from the caller', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.previewInvoice.mockRejectedValue(new Error('Invalid object name dbo.bookings'));
    const res = await GET(get(`?kind=LIMOUSINE&jobId=${JOB_ID}`));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ success: false, error: 'Failed to load the invoice preview' });
    spy.mockRestore();
  });
});
