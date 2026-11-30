import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleView: vi.fn(), getReadPool: vi.fn(), query: vi.fn() }));

vi.mock('@/server/accessControl', () => ({ requireModuleView: m.requireModuleView }));
vi.mock('@/lib/auth', () => ({
  AuthError: class AuthError extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
}));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { NVarChar: () => 'NVarChar' },
}));

import { GET } from './route';

const SUBMISSION = {
  id: 7, ccr_email: 'y@gb.com', num_details: 2, major_claim_tier: null, major_claim_amount: null,
  trip_allowance_total: 4, overtime_start: null, overtime_end: null, overtime_hours: null, overtime_reason: null,
  approval_status: 'PENDING', rejection_reason: null, submitted_at: new Date('2026-10-05T06:32:00Z'), source: 'MOBILE',
  runner_name: 'Yusni', approver_name: null, mobile_user_id: 'U1', amendment_count: 1,
};
const REPORT = {
  id: 'r2', mobile_user_id: 'U1', visit_seq: 1, number_of_detail: 2, major_job_claim: null,
  total_trip_allowance: 4, remarks: 'customer waited', detail_reason: 'second car on site', supersedes_report_id: 'r1',
  vehicle_expenses: JSON.stringify([{ type: 'Petrol', amount: 50, billableToCustomer: true, ccrClaim: true, photoUrls: ['/uploads/r.jpg'], forVehicle: 'REPLACEMENT', vehicleNumber: 'SMD6240J' }]),
};
const CHAIN = [
  { line_id: 'r2', id: 'r2', prev_id: 'r1', number_of_detail: 2, amended_by: 'y@gb.com', amended_via: 'MOBILE', change_reason: 'second car', submitted_at: new Date('2026-10-05T06:37:00Z'), depth: 0 },
  { line_id: 'r2', id: 'r1', prev_id: null, number_of_detail: 1, amended_by: null, amended_via: null, change_reason: null, submitted_at: new Date('2026-10-05T06:32:00Z'), depth: 1 },
];
const DELTA = { id: 9, submission_id: 7, details_delta: 1, amount_delta: 2, reason: 'second car', approval_status: 'PENDING' };

function routedPool(submissions: unknown[]) {
  m.query.mockImplementation(async (text: string) => {
    if (text.includes('FROM fc_runner_submission_deltas')) return { recordset: [DELTA] };
    if (text.includes('WITH chain')) return { recordset: CHAIN };
    if (text.includes('FROM detailing_reports') && text.includes('superseded_at IS NULL')) return { recordset: [REPORT] };
    if (text.includes('FROM fc_runner_submissions')) return { recordset: submissions };
    throw new Error(`unrouted query: ${text.slice(0, 60)}`);
  });
  const request = () => ({ input: vi.fn().mockReturnThis(), query: m.query });
  return { request };
}

const req = new NextRequest('http://localhost/api/detailing/J1/claims');
const params = Promise.resolve({ id: 'J1' });

describe('GET /api/detailing/[id]/claims', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.requireModuleView.mockResolvedValue({ userId: 1 });
  });

  it('attaches effective reports, the amendment chain and deltas to each submission', async () => {
    m.getReadPool.mockResolvedValue(routedPool([SUBMISSION]));
    const res = await GET(req, { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    const sub = body.data[0];
    expect(sub.id).toBe(7);
    expect(sub.submittedBy).toBe('Yusni');
    expect(sub.amendmentCount).toBe(1);
    expect(sub.reports[0]).toEqual({
      id: 'r2', visitSeq: 1, numberOfDetail: 2, majorJobClaim: null, totalTripAllowance: 4, remarks: 'customer waited',
      detailReason: 'second car on site',
      amendments: [{ fromDetails: 1, toDetails: 2, by: 'y@gb.com', at: '2026-10-05T06:37:00.000Z', reason: 'second car', via: 'MOBILE' }],
      expenses: [{
        type: 'Petrol', amount: 50, billableToCustomer: true, ccrClaim: true,
        forVehicle: 'REPLACEMENT', vehicleNumber: 'SMD6240J', photoUrls: ['/uploads/r.jpg'],
      }],
    });
    expect(sub.deltas[0]).toEqual({ id: 9, detailsDelta: 1, amountDelta: 2, reason: 'second car', approvalStatus: 'PENDING' });
    const reportsSql = m.query.mock.calls.map(([q]) => String(q)).find((q) => q.includes('FROM detailing_reports dr') && q.includes('visit_seq'));
    expect(reportsSql).toBeDefined();
    expect(reportsSql).not.toMatch(/auto_claimed = 0/);
  });

  it('runs no report, chain or delta queries when there are no submissions', async () => {
    m.getReadPool.mockResolvedValue(routedPool([]));
    const res = await GET(req, { params });
    expect((await res.json()).data).toEqual([]);
    expect(m.query).toHaveBeenCalledTimes(1);
  });

  it('propagates AuthError status', async () => {
    const { AuthError } = await import('@/lib/auth');
    m.requireModuleView.mockRejectedValue(new AuthError('Forbidden', 403));
    expect((await GET(req, { params })).status).toBe(403);
  });
});
