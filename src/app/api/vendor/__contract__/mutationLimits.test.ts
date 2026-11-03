// Every vendor write route consults its per-user throttle before the service.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const m = vi.hoisted(() => ({ limit: vi.fn(), service: vi.fn() }));

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/vendorPortal/session', () => ({
  vendorPortalEnabled: () => true,
  verifyVendorRequest: vi.fn(async () => ({ vendorUserId: 'vu-a', vendorId: 'vnd-A', username: 'ali', displayName: 'Ali', mustChangePassword: false })),
}));
vi.mock('@/server/vendorPortal/mutationLimit', () => ({ limitVendorMutation: m.limit }));
vi.mock('@/server/vendorPortal/lifecycle', async (o) => ({
  ...(await o<typeof import('@/server/vendorPortal/lifecycle')>()),
  saveDraft: m.service, submitQuote: m.service, amendQuote: m.service, withdrawQuote: m.service, addSupplementary: m.service,
}));
vi.mock('@/server/vendorPortal/readyReturn', async (o) => ({
  ...(await o<typeof import('@/server/vendorPortal/readyReturn')>()),
  markReadyToReturn: m.service, setEstimatedReadyAt: m.service,
}));

import * as quotation from '../quotations/[qid]/route';
import * as estimatedReady from '../quotations/[qid]/estimated-ready/route';
import * as supplementary from '../jobs/[id]/supplementary/route';
import * as readyReturn from '../jobs/[id]/ready-return/route';

const KEY = '3f1c1d2e-8a4b-4c5d-9e6f-0a1b2c3d4e5f';
const req = (method: string, body: unknown) => new NextRequest('http://localhost/api/vendor/x', {
  method,
  headers: { host: 'localhost', origin: 'http://localhost', cookie: 'fleetops_vendor=t', 'content-type': 'application/json', 'idempotency-key': KEY },
  body: JSON.stringify(body),
});
const p = <T,>(v: T) => ({ params: Promise.resolve(v) });

const CASES = [
  ['draft', () => quotation.PATCH(req('PATCH', { action: 'draft', lines: [], expectedRevision: 1 }), p({ qid: '11' }))],
  ['decide', () => quotation.PATCH(req('PATCH', { action: 'submit', lines: [], expectedRevision: 1 }), p({ qid: '11' }))],
  ['decide', () => quotation.PATCH(req('PATCH', { action: 'amend', lines: [], expectedRevision: 1 }), p({ qid: '11' }))],
  ['decide', () => quotation.PATCH(req('PATCH', { action: 'withdraw', expectedRevision: 1 }), p({ qid: '11' }))],
  ['supplementary', () => supplementary.POST(req('POST', { lines: [] }), p({ id: 'job-a' }))],
  ['ready-return', () => readyReturn.POST(req('POST', {}), p({ id: 'job-a' }))],
  ['estimated-ready', () => estimatedReady.PATCH(req('PATCH', { estimatedReadyAt: null, expectedRevision: 1 }), p({ qid: '11' }))],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  m.service.mockResolvedValue({ ok: true });
});

describe.each(CASES)('%s throttle', (action, call) => {
  it('429 from the throttle stops the request before the service', async () => {
    m.limit.mockResolvedValue(NextResponse.json({ success: false, error: 'slow down' }, { status: 429, headers: { 'Retry-After': '60' } }));
    const res = await call();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(m.limit).toHaveBeenCalledWith(action, 'vu-a');
    expect(m.service).not.toHaveBeenCalled();
  });
  it('under the limit the service runs', async () => {
    m.limit.mockResolvedValue(null);
    expect((await call()).status).toBeLessThan(300);
    expect(m.service).toHaveBeenCalledTimes(1);
  });
});
