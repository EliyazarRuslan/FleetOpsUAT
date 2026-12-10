import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => {
  class JobVoucherBusyError extends Error {}
  return {
    JobVoucherBusyError,
    enabled: vi.fn(() => true),
    user: vi.fn(),
    access: vi.fn(),
    find: vi.fn(),
    ensure: vi.fn(),
    rate: vi.fn(),
    template: vi.fn(),
    conditionOn: vi.fn(() => true),
    hasSchema: vi.fn(async () => true),
    findOpen: vi.fn(),
    jobRow: vi.fn(),
  };
});

vi.mock('@/lib/jobMarking/flag', () => ({ jobMarkingEnabled: m.enabled }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/lib/db', () => ({
  sql: { NVarChar: () => 'nvarchar' },
  getReadPool: vi.fn(async () => ({
    request: () => ({ input() { return this; }, query: async () => ({ recordset: m.jobRow() }) }),
  })),
}));
vi.mock('@/server/rentalVouchers/openLink', async (orig) => ({
  ...(await orig<typeof import('@/server/rentalVouchers/openLink')>()),
  findOpenForClose: m.findOpen,
}));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.access }));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: m.rate }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: m.conditionOn }));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.hasSchema }));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ findTemplate: m.template }));
vi.mock('@/server/jobMarking/ensureJobVoucher', () => ({
  findJobVoucher: m.find,
  ensureJobVoucher: m.ensure,
  JobVoucherBusyError: m.JobVoucherBusyError,
}));

const closeTwo = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock('@/server/rentalVouchers/closeTwoSection', () => ({ closeTwoSectionVoucher: closeTwo.fn }));

import { GET, POST } from './route';

const ctx = (id = 'job-1') => ({ params: Promise.resolve({ id }) });
const get = (query = '?kind=rental') => new NextRequest(`http://localhost/api/mobile/assignments/job-1/voucher${query}`);
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/mobile/assignments/job-1/voucher', {
    method: 'POST',
    body: JSON.stringify(body),
  });
const goodBody = { voucherType: 'rental-st-passenger', formData: {} };
const voucher = { id: 7, voucherNo: 'VF-7', voucherType: 'rental-st-passenger', status: 'DRAFT' };

beforeEach(() => {
  vi.clearAllMocks();
  m.enabled.mockReturnValue(true);
  m.user.mockResolvedValue({ id: 'u1', fullName: 'Ali', email: 'a@x.sg' });
  m.access.mockResolvedValue('OK');
  m.rate.mockResolvedValue({ allowed: true, resetIn: 1000 });
  m.template.mockImplementation((t: string) => {
    if (t === 'rental-st-passenger') return { id: t, sections: [{ key: 'open', condition: { role: 'CHECK_OUT' } }] };
    if (t === 'rental-st-close-passenger') return { id: t, sections: [{ key: 'close', condition: { role: 'CHECK_IN' } }] };
    if (t === 'rental-st-open-passenger') return { id: t, sections: [{ key: 'open', condition: { role: 'CHECK_OUT' } }] };
    if (t === 'service-breakdown') return { id: t, sections: [{ key: 'breakdown' }, { key: 'signoff' }] };
    return null;
  });
  m.conditionOn.mockReturnValue(true);
  m.hasSchema.mockResolvedValue(true);
  m.find.mockResolvedValue(null);
  m.findOpen.mockResolvedValue({ kind: 'none' });
  m.jobRow.mockReturnValue([{ vehicle_number: 'spc 9289u' }]);
  m.ensure.mockResolvedValue({ voucher, created: true });
});

describe('GET /voucher', () => {
  it('404 when the flag is off', async () => {
    m.enabled.mockReturnValue(false);
    expect((await GET(get(), ctx())).status).toBe(404);
  });
  it('401 without a user', async () => {
    m.user.mockResolvedValue(null);
    expect((await GET(get(), ctx())).status).toBe(401);
  });
  it('400 for an invalid job id', async () => {
    expect((await GET(get(), ctx('x'.repeat(101)))).status).toBe(400);
  });
  it('404 when the caller is not on the job', async () => {
    m.access.mockResolvedValue('NOT_ASSIGNED');
    const res = await GET(get(), ctx());
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Job not found');
  });
  it('returns null when the job has no voucher', async () => {
    const res = await GET(get(), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { voucher: null } });
  });
  it('returns the job voucher ref', async () => {
    m.find.mockResolvedValue(voucher);
    expect((await (await GET(get(), ctx())).json()).data.voucher).toEqual(voucher);
    expect(m.find).toHaveBeenCalledWith('job-1', 'rental');
  });
  it('kind is required', async () => {
    const res = await GET(get(''), ctx());
    expect(res.status).toBe(400);
    expect(m.find).not.toHaveBeenCalled();
  });
  it('an unknown kind is refused', async () => {
    for (const query of ['?kind=pre-open', '?kind=', "?kind=exchange'%20OR%201=1"]) {
      expect((await GET(get(query), ctx())).status).toBe(400);
    }
    expect(m.find).not.toHaveBeenCalled();
  });
  it('asks the store for the kind in the query', async () => {
    await GET(get('?kind=exchange'), ctx());
    expect(m.find).toHaveBeenCalledWith('job-1', 'exchange');
    await GET(get('?kind=breakdown'), ctx());
    expect(m.find).toHaveBeenCalledWith('job-1', 'breakdown');
  });
});

describe('GET /voucher with a leg', () => {
  it('leg=open asks for that leg and answers no link', async () => {
    m.find.mockResolvedValue(voucher);
    const body = await (await GET(get('?kind=rental&leg=open'), ctx())).json();
    expect(m.find).toHaveBeenCalledWith('job-1', 'rental', 'open');
    expect(body.data).toEqual({ voucher });
    expect(m.findOpen).not.toHaveBeenCalled();
  });
  it('leg=close answers the link for the typed plate', async () => {
    const link = { kind: 'signed', voucherId: 7, voucherNo: 'VF-000007', term: 'st', twoSection: false };
    m.findOpen.mockResolvedValue(link);
    const body = await (await GET(get('?kind=rental&leg=close&plate=spc%209289u'), ctx())).json();
    expect(m.find).toHaveBeenCalledWith('job-1', 'rental', 'close');
    expect(m.findOpen).toHaveBeenCalledWith('SPC9289U');
    expect(body.data.link).toEqual(link);
  });
  it('leg=close defaults the plate to the job vehicle', async () => {
    await GET(get('?kind=rental&leg=close'), ctx());
    expect(m.findOpen).toHaveBeenCalledWith('SPC9289U');
  });
  it('leg=close with no plate anywhere answers no link', async () => {
    m.jobRow.mockReturnValue([{ vehicle_number: null }]);
    const body = await (await GET(get('?kind=rental&leg=close'), ctx())).json();
    expect(body.data).toEqual({ voucher: null });
  });
  it('a bad leg, or a leg on another kind, is 400', async () => {
    expect((await GET(get('?kind=rental&leg=x'), ctx())).status).toBe(400);
    expect((await GET(get('?kind=exchange&leg=open'), ctx())).status).toBe(400);
  });
});

describe('POST /voucher for a Close leg', () => {
  const closeBody = { voucherType: 'rental-st-close-passenger', vehicleNumber: 'SPC9289U', formData: {} };
  it('400 without the car plate', async () => {
    const res = await POST(post({ ...closeBody, vehicleNumber: ' ' }), ctx());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Enter the car's plate first");
    expect(m.ensure).not.toHaveBeenCalled();
  });
  it('400 with the shared plate message for a plate that is not one (I1)', async () => {
    const res = await POST(post({ ...closeBody, vehicleNumber: 'not a plate' }), ctx());
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Enter a valid vehicle plate, e.g. SBA1234A');
    expect(m.ensure).not.toHaveBeenCalled();
  });
  it('a hyphenated plate is accepted and stored normalised (I1)', async () => {
    m.ensure.mockResolvedValue({ voucher: { ...voucher, id: 8, voucherType: 'rental-st-close-passenger' }, created: true });
    expect((await POST(post({ ...closeBody, vehicleNumber: ' spc-9289u ' }), ctx())).status).toBe(201);
    expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({ vehicleNumber: 'SPC9289U' }));
  });
  it('409 OPEN_VOUCHER_UNSIGNED with the Open voucher number', async () => {
    m.ensure.mockResolvedValue({ openUnsigned: { voucherNo: 'VF-000123' } });
    const res = await POST(post(closeBody), ctx());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: "Open voucher VF-000123 for SPC9289U isn't signed yet. Ask the office to void it if it was abandoned.",
      code: 'OPEN_VOUCHER_UNSIGNED',
      openVoucherNo: 'VF-000123',
    });
  });
  it('creates a second voucher on a reopened job whose Open leg is already signed', async () => {
    m.find.mockResolvedValue({ ...voucher, voucherType: 'rental-st-open-passenger', status: 'SIGNED' });
    const closeVoucher = { ...voucher, id: 8, voucherType: 'rental-st-close-passenger' };
    m.ensure.mockResolvedValue({ voucher: closeVoucher, created: true });
    const res = await POST(post(closeBody), ctx());
    expect(res.status).toBe(201);
    expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({ voucherType: 'rental-st-close-passenger', vehicleNumber: 'SPC9289U' }));
    expect((await res.json()).data.voucher.id).toBe(8);
  });
  describe('closing an old two-section voucher', () => {
    const closeVoucher = { ...voucher, id: 8, voucherNo: 'VF-000008', voucherType: 'rental-st-close-passenger' };
    const link = { kind: 'signed', voucherId: 55, voucherNo: 'VF-000055', term: 'st', twoSection: true };
    it('finalises the old voucher with the new Close number and the caller', async () => {
      m.ensure.mockResolvedValue({ voucher: closeVoucher, created: true, link });
      closeTwo.fn.mockResolvedValue(undefined);
      const res = await POST(post(closeBody), ctx());
      expect(res.status).toBe(201);
      expect(closeTwo.fn).toHaveBeenCalledWith(55, 'VF-000008', { id: 'u1', name: 'Ali' });
    });
    it('a failure is logged and the Close is still created (201)', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      m.ensure.mockResolvedValue({ voucher: closeVoucher, created: true, link });
      closeTwo.fn.mockRejectedValue(new Error('pdf down'));
      const res = await POST(post(closeBody), ctx());
      expect(res.status).toBe(201);
      expect(error).toHaveBeenCalled();
      error.mockRestore();
    });
    it('not called when the Close already existed (not created now)', async () => {
      m.ensure.mockResolvedValue({ voucher: closeVoucher, created: false, link });
      await POST(post(closeBody), ctx());
      expect(closeTwo.fn).not.toHaveBeenCalled();
    });
  });
  describe("the job's own vehicle number is not pattern-checked (R2)", () => {
    const closeVoucher = { ...voucher, id: 8, voucherType: 'rental-st-close-passenger' };
    it.each([
      ['TBA', 'TBA', 'TBA'],
      ['SBA1234A/SBB5678B', ' sba1234a/sbb5678b ', 'SBA1234A/SBB5678B'],
      ['SH 12345', 'sh-12345', 'SH12345'],
    ])('job %j: a Close-only visit posting %j is created, stored as %j', async (jobPlate, posted, stored) => {
      m.jobRow.mockReturnValue([{ vehicle_number: jobPlate }]);
      m.ensure.mockResolvedValue({ voucher: closeVoucher, created: true });
      const res = await POST(post({ ...closeBody, vehicleNumber: posted }), ctx());
      expect(res.status).toBe(201);
      expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({ voucherType: 'rental-st-close-passenger', vehicleNumber: stored }));
    });
    it('a typed plate that differs from the job and is not a plate is still 400', async () => {
      m.jobRow.mockReturnValue([{ vehicle_number: 'TBA' }]);
      const res = await POST(post({ ...closeBody, vehicleNumber: 'TBB' }), ctx());
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('Enter a valid vehicle plate, e.g. SBA1234A');
      expect(m.ensure).not.toHaveBeenCalled();
    });
    it('a blank plate is still asked for, whatever the job holds', async () => {
      m.jobRow.mockReturnValue([{ vehicle_number: 'TBA' }]);
      const res = await POST(post({ ...closeBody, vehicleNumber: '' }), ctx());
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Enter the car's plate first");
    });
    it('a typed valid plate of another car on a TBA job is accepted (Open-Close trip)', async () => {
      m.jobRow.mockReturnValue([{ vehicle_number: 'TBA' }]);
      m.ensure.mockResolvedValue({ voucher: closeVoucher, created: true });
      expect((await POST(post({ ...closeBody, vehicleNumber: 'snb 2222-b' }), ctx())).status).toBe(201);
      expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({ vehicleNumber: 'SNB2222B' }));
    });
  });
  it('a two-section id is still created as today, with no plate needed', async () => {
    const res = await POST(post({ voucherType: 'rental-st-passenger', formData: {} }), ctx());
    expect(res.status).toBe(201);
  });
});

describe('POST /voucher', () => {
  it('404 when the flag is off', async () => {
    m.enabled.mockReturnValue(false);
    expect((await POST(post(goodBody), ctx())).status).toBe(404);
  });
  it('401 without a user', async () => {
    m.user.mockResolvedValue(null);
    expect((await POST(post(goodBody), ctx())).status).toBe(401);
  });
  it('429 with Retry-After when rate limited', async () => {
    m.rate.mockResolvedValue({ allowed: false, resetIn: 4000 });
    const res = await POST(post(goodBody), ctx());
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('4');
    expect(m.rate).toHaveBeenCalledWith('mobile-job-voucher:u1', { max: 30, windowMs: 15 * 60 * 1000 });
  });
  it('400 for an invalid job id', async () => {
    expect((await POST(post(goodBody), ctx('x'.repeat(101)))).status).toBe(400);
  });
  it('404 Job not found when the caller is not on the job', async () => {
    m.access.mockResolvedValue('NOT_FOUND');
    const res = await POST(post(goodBody), ctx());
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('Job not found');
    expect(m.ensure).not.toHaveBeenCalled();
  });
  it('400 for an unknown voucher type', async () => {
    expect((await POST(post({ ...goodBody, voucherType: 'nope' }), ctx())).status).toBe(400);
  });
  it('400 for pre-open-check even when it has a template', async () => {
    m.template.mockReturnValue({ id: 'pre-open-check' });
    expect((await POST(post({ ...goodBody, voucherType: 'pre-open-check' }), ctx())).status).toBe(400);
    expect(m.ensure).not.toHaveBeenCalled();
  });
  it('400 for an invalid body', async () => {
    expect((await POST(post({ formData: {} }), ctx())).status).toBe(400);
  });
  it('400 for oversized form data', async () => {
    const big = { voucherType: 'rental-st-passenger', formData: { a: 'x'.repeat(70_000) } };
    expect((await POST(post(big), ctx())).status).toBe(400);
  });
  it('409 when the condition schema is missing', async () => {
    m.hasSchema.mockResolvedValue(false);
    const res = await POST(post(goodBody), ctx());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('CONDITION_REQUIRED');
  });
  it('opens the service breakdown form without the damage-check setting (it has no drawing)', async () => {
    m.conditionOn.mockReturnValue(false);
    m.hasSchema.mockResolvedValue(false);
    const res = await POST(post({ voucherType: 'service-breakdown', formData: {} }), ctx());
    expect(res.status).toBe(201);
    expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({ voucherType: 'service-breakdown' }));
  });
  it('409 OTHER_FORM_SIGNED naming the signed form when the job cannot switch', async () => {
    m.ensure.mockResolvedValue({ conflict: { signedKind: 'exchange', title: 'Vehicle Exchange Form', reason: 'signed' } });
    const res = await POST(post({ voucherType: 'service-breakdown', formData: {} }), ctx());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false,
      error: 'A signed Vehicle Exchange Form is already on this job.',
      code: 'OTHER_FORM_SIGNED',
      signedKind: 'exchange',
    });
  });
  it('409 names a marked (unsigned) form too', async () => {
    m.ensure.mockResolvedValue({ conflict: { signedKind: 'exchange', title: 'Vehicle Exchange Form', reason: 'marked' } });
    const res = await POST(post({ voucherType: 'service-breakdown', formData: {} }), ctx());
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('A Vehicle Exchange Form with damage marks is already on this job.');
  });
  it('503 BUSY when the lock cannot be taken', async () => {
    m.ensure.mockRejectedValue(new m.JobVoucherBusyError());
    const res = await POST(post(goodBody), ctx());
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe('BUSY');
  });
  it('201 then 200 with the same voucher', async () => {
    const first = await POST(post(goodBody), ctx());
    m.ensure.mockResolvedValue({ voucher, created: false });
    const second = await POST(post(goodBody), ctx());
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect((await first.json()).data.voucher.id).toBe((await second.json()).data.voucher.id);
  });
  it('uses only the URL job id; a body jobId is ignored', async () => {
    await POST(post({ ...goodBody, jobId: 'other-job' }), ctx());
    expect(m.ensure).toHaveBeenCalledWith(expect.objectContaining({
      jobId: 'job-1',
      createdBy: { id: 'u1', name: 'Ali' },
    }));
    expect(m.access).toHaveBeenCalledWith(expect.anything(), 'job-1', expect.anything());
  });
});
