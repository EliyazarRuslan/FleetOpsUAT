import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * GET /api/reports/[key]/data — the dashboard payload. What is pinned here:
 * the response shape the client codes against, the registry key check, the
 * shared date-range validation, the 1000-row cap per sheet, and that the whole
 * thing sits behind the reports module's view gate.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { AuthError, gate: vi.fn(), jobs: [] as Record<string, unknown>[] };
});

vi.mock('@/lib/auth', () => ({ AuthError: m.AuthError }));
vi.mock('@/server/accessControl', () => ({ requireModuleView: m.gate }));
vi.mock('@/lib/db', () => {
  const makeRequest = () => {
    const ctx = {
      input: vi.fn(() => ctx),
      query: vi.fn(async (text: string) => ({
        recordset: text.includes('fc_detailing_jobs') && !text.includes('fc_detailing_job_') ? m.jobs : [],
      })),
    };
    return ctx;
  };
  return {
    getReadPool: vi.fn(async () => ({ request: vi.fn(makeRequest) })),
    getPool: vi.fn(async () => ({ request: vi.fn(makeRequest) })),
    sql: { VarChar: (n: number) => `VarChar(${n})`, NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int', Date: 'Date' },
  };
});

const { GET } = await import('./route');

function call(key: string, query = 'from=2026-07-01&to=2026-07-31') {
  return GET(new NextRequest(`http://localhost/api/reports/${key}/data?${query}`), {
    params: Promise.resolve({ key }),
  });
}

function job(index: number): Record<string, unknown> {
  return {
    id: `J${index}`, job_date: '2026-07-01', time_slot: '0930', status: 'COMPLETED',
    company: 'ACME', vehicle_number: `SBA${index}`, pick_up_by: 'Ken Ng', completed_by: 'Ken Ng',
    created_at: new Date('2026-07-01T01:00:00Z'), updated_at: new Date('2026-07-01T05:00:00Z'),
    workshop_scopes: JSON.stringify([{ workshop: 'Vicom', scope: 'Servicing' }]),
  };
}

beforeEach(() => {
  m.gate.mockReset();
  m.gate.mockResolvedValue({ id: 'u1', role: 'branch_manager' });
  m.jobs = [job(1), job(2)];
});

describe('GET /api/reports/[key]/data', () => {
  it('returns the report metadata, its viz and its sheets', async () => {
    const response = await call('total-jobs-created');
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body).toMatchObject({
      key: 'total-jobs-created',
      label: 'Total Jobs Scheduled',
      group: 'management',
      from: '2026-07-01',
      to: '2026-07-31',
    });
    expect(body.description).toBeTruthy();
    expect(body.viz.charts.length).toBeGreaterThan(0);
    expect(body.viz.tableSheet).toBe('Jobs');

    // Sheets arrive shaped for a table: named, with column defs and rows.
    const jobsSheet = body.sheets.find((s: { name: string }) => s.name === 'Jobs');
    expect(jobsSheet.columns[0]).toEqual({ key: 'jobDate', label: 'Job Date' });
    expect(jobsSheet.rows).toHaveLength(2);
    expect(jobsSheet.truncated).toBeUndefined();
  });

  it('reads the same numbers the workbook would', async () => {
    const body = await (await call('total-jobs-created')).json();
    const summary = body.sheets.find((s: { name: string }) => s.name === 'Summary');
    expect(summary.rows[0]).toMatchObject({ metric: 'Total jobs created', value: 2 });
  });

  it('caps rows per sheet at 1000 and flags the sheet as truncated', async () => {
    m.jobs = Array.from({ length: 1200 }, (_, i) => job(i));

    const body = await (await call('total-jobs-created')).json();
    const jobsSheet = body.sheets.find((s: { name: string }) => s.name === 'Jobs');
    expect(jobsSheet.rows).toHaveLength(1000);
    expect(jobsSheet.truncated).toBe(true);

    // Short sheets are untouched, and the aggregate still counts all 1200.
    const summary = body.sheets.find((s: { name: string }) => s.name === 'Summary');
    expect(summary.rows[0]).toMatchObject({ value: 1200 });
    expect(summary.truncated).toBeUndefined();
  });

  it('404s an unknown key without touching the gate or the pool', async () => {
    const response = await call('../../etc/passwd');
    expect(response.status).toBe(404);
    expect(m.gate).not.toHaveBeenCalled();
  });

  it('gates on the reports module view permission', async () => {
    await call('failure-reasons');
    expect(m.gate).toHaveBeenCalledWith(expect.anything(), 'reports', {
      legacyRoles: ['super_admin', 'branch_manager', 'finance'],
    });
  });

  it('surfaces an auth failure with its own status', async () => {
    m.gate.mockRejectedValue(new m.AuthError('Forbidden', 403));
    const response = await call('total-jobs-created');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ success: false, error: 'Forbidden' });
  });

  it.each([
    ['missing dates', ''],
    ['a non-ISO date', 'from=01/07/2026&to=2026-07-31'],
    ['from after to', 'from=2026-07-31&to=2026-07-01'],
    ['a window over 400 days', 'from=2024-01-01&to=2026-07-31'],
  ])('400s on %s', async (_label, query) => {
    const response = await call('total-jobs-created', query);
    expect(response.status).toBe(400);
    expect((await response.json()).success).toBe(false);
  });
});
