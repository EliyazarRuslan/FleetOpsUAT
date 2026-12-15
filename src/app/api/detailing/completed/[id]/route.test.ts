import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { GET } from './route';

const query = vi.hoisted(() => vi.fn());
vi.mock('@/server/accessControl', () => ({ requireModuleView: vi.fn() }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({ request: () => ({ input() { return this; }, query }) }),
  sql: { VarChar: vi.fn(), NVarChar: vi.fn() },
}));

it('includes the agreement and its latest status in completed detailing details', async () => {
  query.mockResolvedValueOnce({ recordset: [{ id: 'j', agreement_no: 'N', agreement_status: 'COMPLETE' }] })
    .mockResolvedValue({ recordset: [] });
  const response = await GET(new NextRequest('http://localhost/'), { params: Promise.resolve({ id: 'j' }) });
  expect(query.mock.calls[0][0]).toContain('j.agreement_no');
  expect((await response.json()).data.job).toMatchObject({ agreementNo: 'N', agreementStatus: 'COMPLETE' });
});

const ready = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: ready }));

it('reads completed jobs before migration', async () => {
  ready.mockResolvedValueOnce(false);
  query.mockClear().mockResolvedValueOnce({ recordset: [{ id: 'j' }] }).mockResolvedValue({ recordset: [] });
  const response = await GET(new NextRequest('http://localhost/'), { params: Promise.resolve({ id: 'j' }) });
  expect(query.mock.calls[0][0]).not.toContain('agreement_');
  expect((await response.json()).data.job).toMatchObject({ agreementNo: null, agreementStatus: null });
});
