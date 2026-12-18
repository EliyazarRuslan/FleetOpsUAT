import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from './testing/routeHarness';

const m = vi.hoisted(() => ({ ready: vi.fn(), active: vi.fn() }));
vi.mock('./schema', () => ({ agreementSigningReady: (...a: unknown[]) => m.ready(...a) }));
vi.mock('./store', () => ({ getActiveForJob: (...a: unknown[]) => m.active(...a) }));

import { signingBlocksDelivery, signingBlocksHandOut, signRequiredResponse } from './deliveredGate';

const pool = {} as never;
const openRental = { scope: 'Open Rental', workshop: 'Customer' };

beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockResolvedValue(true);
  m.active.mockResolvedValue(signingRow({ status: 'awaiting' }));
});
afterEach(() => vi.unstubAllEnvs());

describe('signingBlocksDelivery', () => {
  const blocks = (target: { scope: string }) => signingBlocksDelivery(pool, 'J1', target, {}, [target]);
  it('blocks an Open Rental or Open-Close leg while the agreement awaits a signature', async () => {
    expect(await blocks(openRental)).toBe(true);
    expect(await blocks({ scope: 'Open-Close Rental' })).toBe(true);
    expect(m.active).toHaveBeenCalledWith(pool, 'J1');
  });

  it.each(['placing', 'signed', 'unable'] as const)('lets %s through', async status => {
    m.active.mockResolvedValue(signingRow({ status }));
    expect(await blocks(openRental)).toBe(false);
  });

  it('lets a job without a signing through', async () => {
    m.active.mockResolvedValue(null);
    expect(await blocks(openRental)).toBe(false);
  });

  it('never looks on other legs', async () => {
    expect(await blocks({ scope: 'Close Rental' })).toBe(false);
    expect(await blocks({ scope: 'Detailing' })).toBe(false);
    expect(m.ready).not.toHaveBeenCalled();
  });

  it('is off when the flag or schema is off', async () => {
    m.ready.mockResolvedValue(false);
    expect(await blocks(openRental)).toBe(false);
    expect(m.active).not.toHaveBeenCalled();
  });

  it('answers with the agreed copy and code', async () => {
    const res = signRequiredResponse();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, error: 'Customer must sign the rental agreement.', code: 'AGREEMENT_SIGN_REQUIRED',
    });
  });
});

type JobRow = { job_type: string | null; job_scope: string | null; time_slot: string | null; workshop_scopes: string | null };

/** A read pool whose one query answers `rows`; records the SQL and inputs it got. */
function readPool(rows: JobRow[]) {
  const seen = { sql: '', inputs: {} as Record<string, unknown> };
  const pool = {
    request() {
      const req = {
        input(name: string, _type: unknown, value: unknown) { seen.inputs[name] = value; return req; },
        async query(text: string) { seen.sql = text; return { recordset: rows }; },
      };
      return req;
    },
  };
  return { pool: pool as never, seen };
}

const job = (over: Partial<JobRow>): JobRow => ({ job_type: null, job_scope: null, time_slot: null, workshop_scopes: null, ...over });

describe('signingBlocksHandOut (rentals lane hand-out)', () => {
  it('holds an OPEN_RENTAL-lane job awaiting a signature', async () => {
    const { pool, seen } = readPool([job({ time_slot: 'OPEN_RENTAL', job_scope: 'Open Rental' })]);
    expect(await signingBlocksHandOut(pool, 'sba 1234-a')).toBe(true);
    expect(seen.inputs).toEqual({ plate: 'SBA1234A', awaiting: 'awaiting' });
    expect(seen.sql).toMatch(/s\.status = @awaiting/);
    expect(seen.sql).toMatch(/NOT IN \('COMPLETED', 'READY_RETURN', 'CANCELLED', 'FAILED'\)/);
  });

  it('holds a time-slot Open Rental job (the shape real jobs with a delivered leg have)', async () => {
    const { pool } = readPool([job({ time_slot: '0930', job_scope: 'Open Rental', workshop_scopes: '[{"scope":"Open Rental","workshop":"Customer"}]' })]);
    expect(await signingBlocksHandOut(pool, 'SBA1234A')).toBe(true);
  });

  it('holds an Open-Close job, by scope or by its workshop leg alone', async () => {
    expect(await signingBlocksHandOut(readPool([job({ job_scope: 'OPEN/CLOSE JOB' })]).pool, 'SBA1234A')).toBe(true);
    expect(await signingBlocksHandOut(readPool([job({ workshop_scopes: '[{"workshop":"Open-Close Rental"}]' })]).pool, 'SBA1234A')).toBe(true);
  });

  it('lets a plate through when nothing awaits, or only a job that cannot carry an agreement', async () => {
    expect(await signingBlocksHandOut(readPool([]).pool, 'SBA1234A')).toBe(false);
    expect(await signingBlocksHandOut(readPool([job({ job_scope: 'Detailing', time_slot: '0930' })]).pool, 'SBA1234A')).toBe(false);
  });

  it('is off when the flag or schema is off, and for a blank plate', async () => {
    m.ready.mockResolvedValue(false);
    const { pool, seen } = readPool([job({ time_slot: 'OPEN_RENTAL', job_scope: 'Open Rental' })]);
    expect(await signingBlocksHandOut(pool, 'SBA1234A')).toBe(false);
    expect(seen.sql).toBe('');
    m.ready.mockResolvedValue(true);
    expect(await signingBlocksHandOut(pool, '  ')).toBe(false);
    expect(m.ready).toHaveBeenCalledTimes(1);
  });
});

it('releases a hand-out when all signing legs are closed', async () => {
  const workshop_scopes = JSON.stringify([{ ...openRental, completed: true }]);
  expect(await signingBlocksHandOut(readPool([job({ workshop_scopes })]).pool, 'SBA1234A')).toBe(false);
});

it('holds delivery on a fallback rental only while signable and without explicit signing legs', async () => {
  const target = { scope: 'Delivery' };
  const rental = { jobType: 'Open Rental', status: 'IN_PROGRESS' };
  expect(await signingBlocksDelivery(pool, 'J1', target, rental, [target])).toBe(true);
  expect(await signingBlocksDelivery(pool, 'J1', target, { ...rental, status: 'FAILED' }, [target])).toBe(false);
  expect(await signingBlocksDelivery(pool, 'J1', target, rental, [target, openRental])).toBe(false);
});
