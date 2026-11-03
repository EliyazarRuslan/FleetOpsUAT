import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireAction: vi.fn(), setting: vi.fn(), findJob: vi.fn(), mint: vi.fn() }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireAction }));
vi.mock('@/server/appSettings', () => ({ getBooleanSetting: m.setting }));
vi.mock('@/server/db', () => ({ getDb: () => ({ workshopJob: { findUnique: m.findJob } }) }));
vi.mock('@/server/quotationPortal', () => ({ mintQuotationToken: m.mint }));

import { POST } from './route';

const req = () => new NextRequest('http://localhost/api/quotations/portal', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workshopJobId: 'wj1' }),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAction.mockResolvedValue({ userId: 3 });
  m.findJob.mockResolvedValue({ id: 'wj1', status: 'ONGOING' });
  m.mint.mockResolvedValue({ url: 'https://x/q/abc' });
});

describe('POST /api/quotations/portal — legacy link switch', () => {
  it('on (default) → link minted', async () => {
    m.setting.mockResolvedValue(true);
    const res = await POST(req());
    expect(res.status).toBe(201);
    expect(m.setting).toHaveBeenCalledWith('quotation.legacy_link_enabled');
    expect(m.mint).toHaveBeenCalledWith('wj1', 3);
  });
  it('off → 410, nothing minted', async () => {
    m.setting.mockResolvedValue(false);
    const res = await POST(req());
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ success: false, error: 'New links are switched off — use the vendor portal' });
    expect(m.mint).not.toHaveBeenCalled();
    expect(m.findJob).not.toHaveBeenCalled();
  });
  it('unreadable setting → treated as on (logged), link minted', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.setting.mockRejectedValue(new Error('db down'));
    expect((await POST(req())).status).toBe(201);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
