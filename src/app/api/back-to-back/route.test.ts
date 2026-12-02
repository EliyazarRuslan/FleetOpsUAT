import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { AuthError, requireModuleView: vi.fn(), hasTable: vi.fn(), forJob: vi.fn(), open: vi.fn() };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(async () => ({})) }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: m.hasTable }));
vi.mock('@/server/backToBack/officeList', () => ({ backToBackRowsForJob: m.forJob, openBackToBackRows: m.open }));

import { GET } from './route';

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/back-to-back${qs}`));

beforeEach(() => {
  m.requireModuleView.mockReset().mockResolvedValue({ userId: 1, email: 'a@x.com', roles: ['cce'] });
  m.hasTable.mockReset().mockResolvedValue(true);
  m.forJob.mockReset().mockResolvedValue([{ id: 77 }]);
  m.open.mockReset().mockResolvedValue([{ id: 1 }, { id: 2 }]);
});

describe('GET /api/back-to-back', () => {
  it('rows for one job (source or B job)', async () => {
    const res = await get('?jobId=job-r');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: [{ id: 77 }] });
    expect(m.forJob).toHaveBeenCalledWith('job-r');
    expect(m.requireModuleView).toHaveBeenCalledWith(expect.anything(), 'detailing');
  });

  it('every OPEN row', async () => {
    const res = await get('?status=OPEN');
    expect(await res.json()).toEqual({ success: true, data: [{ id: 1 }, { id: 2 }] });
    expect(m.open).toHaveBeenCalled();
  });

  it.each(['', '?status=CLOSED', '?jobId=', `?jobId=${'x'.repeat(101)}`, '?jobId=a&status=OPEN'])('400 for %s', async (qs) => {
    expect((await get(qs)).status).toBe(400);
    expect(m.forJob).not.toHaveBeenCalled();
    expect(m.open).not.toHaveBeenCalled();
  });

  it('403 without the detailing module', async () => {
    m.requireModuleView.mockRejectedValue(new m.AuthError('Insufficient permissions', 403));
    expect((await get('?status=OPEN')).status).toBe(403);
    expect(m.open).not.toHaveBeenCalled();
  });

  it('503 before the migration', async () => {
    m.hasTable.mockResolvedValue(false);
    const res = await get('?status=OPEN');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'BACK_TO_BACK_NOT_SET_UP' });
  });
});
