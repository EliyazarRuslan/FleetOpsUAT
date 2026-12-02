import { beforeEach, describe, expect, it, vi } from 'vitest';

type Call = { inputs: Record<string, unknown>; text: string; via: 'read' | 'tx' };
const calls: Call[] = [];
let results: { recordset: unknown[] }[] = [];

function fakeRequest(via: 'read' | 'tx') {
  return () => {
    const call: Call = { inputs: {}, text: '', via };
    const req = {
      input(name: string, _type: unknown, value: unknown) {
        call.inputs[name] = value;
        return req;
      },
      async query(text: string) {
        call.text = text;
        calls.push(call);
        return results.shift() ?? { recordset: [] };
      },
    };
    return req;
  };
}

const m = vi.hoisted(() => ({
  mapDetailingRow: vi.fn(),
  openBackToBackByRole: vi.fn(),
  backToBackScope: vi.fn(),
}));

vi.mock('@/lib/db', () => {
  const t = (name: string) => Object.assign((len?: unknown) => ({ name, len }), { typeName: name });
  return {
    getReadPool: vi.fn(async () => ({ request: fakeRequest('read') })),
    sql: { Int: t('Int'), NVarChar: t('NVarChar') },
  };
});
vi.mock('@/server/mobile/detailingCard', () => ({
  DETAILING_COLUMNS: 'j.id', VEHICLE_FLEET_JOIN: '', CUSTODY_APPLY: '', mapDetailingRow: m.mapDetailingRow,
}));
vi.mock('./ledger', () => ({ openBackToBackByRole: m.openBackToBackByRole }));
vi.mock('@/lib/backToBack/scope', async (orig) => ({
  ...(await orig<typeof import('@/lib/backToBack/scope')>()),
  backToBackScope: m.backToBackScope,
}));

import { backToBackScopeForJob, recordedVehicleOutcome } from './jobScope';

const caller = { email: 'ravi@x.com', fullName: 'Ravi Kumar' };
const CARD = { id: 'job-1', status: 'READY_RETURN' };

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  results = [];
  m.mapDetailingRow.mockReturnValue(CARD);
  m.openBackToBackByRole.mockResolvedValue(null);
  m.backToBackScope.mockReturnValue({ allowed: true, reason: null });
});

describe('recordedVehicleOutcome', () => {
  it('maps the latest Recovery Form outcome action', async () => {
    results = [{ recordset: [{ action: 'RECOVERY_OUTCOME_FIXED' }] }];
    await expect(recordedVehicleOutcome('job-1')).resolves.toBe('RETURNED');
    expect(calls[0].inputs.jobId).toBe('job-1');
    expect(calls[0].text).toMatch(/FROM fc_detailing_job_actions/);
    expect(calls[0].text).toMatch(/ORDER BY a\.created_at DESC, a\.id DESC/);
  });

  it('null when none is recorded', async () => {
    await expect(recordedVehicleOutcome('job-1')).resolves.toBeNull();
  });
});

describe('backToBackScopeForJob', () => {
  it('not found when the job row is missing', async () => {
    results = [{ recordset: [] }];
    await expect(backToBackScopeForJob('job-x', caller)).resolves.toEqual({ found: false });
    expect(m.backToBackScope).not.toHaveBeenCalled();
  });

  it("loads the caller's card and passes the recorded outcome and open Back-To-Back to the scope", async () => {
    results = [{ recordset: [{ id: 'job-1' }] }, { recordset: [{ action: 'RECOVERY_OUTCOME_OUTSOURCED' }] }];
    m.openBackToBackByRole.mockResolvedValue({ id: 7 });
    m.backToBackScope.mockReturnValue({ allowed: false, reason: 'OPEN_BACK_TO_BACK' });
    const out = await backToBackScopeForJob('job-1', caller);
    expect(out).toEqual({ found: true, card: CARD, scope: { allowed: false, reason: 'OPEN_BACK_TO_BACK' } });
    expect(m.mapDetailingRow).toHaveBeenCalledWith({ id: 'job-1' }, 'Ravi Kumar', 'ravi@x.com');
    expect(m.backToBackScope).toHaveBeenCalledWith(CARD, { hasOpenBackToBack: true, vehicleOutcome: 'OUTSOURCED' });
    expect(calls[0].inputs.jobId).toBe('job-1');
    expect(calls[0].text).toMatch(/WHERE j\.id = @jobId/);
  });

  it('runs every read on the given transaction', async () => {
    results = [{ recordset: [{ id: 'job-1' }] }, { recordset: [] }];
    const tx = { request: vi.fn(fakeRequest('tx')) };
    await backToBackScopeForJob('job-1', caller, tx as never);
    expect(calls.map((c) => c.via)).toEqual(['tx', 'tx']);
    expect(m.openBackToBackByRole).toHaveBeenCalledWith('job-1', 'source', tx);
  });

  it('checks only rows this job started: a B job whose own row is open may chain', async () => {
    results = [{ recordset: [{ id: 'job-b' }] }, { recordset: [] }];
    await backToBackScopeForJob('job-b', caller);
    expect(m.openBackToBackByRole).toHaveBeenCalledWith('job-b', 'source', undefined);
    expect(m.backToBackScope).toHaveBeenCalledWith(CARD, { hasOpenBackToBack: false, vehicleOutcome: null });
  });
});
