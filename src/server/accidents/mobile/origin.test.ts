import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('../__fixtures__/fakeDb')).dbModule);
const m = vi.hoisted(() => ({ callerJobAccess: vi.fn() }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
import { callsMatching, onSql, resetDb } from '../__fixtures__/fakeDb';
import { AccidentError } from '../errors';
import { createOriginSchema, resolveCreateOrigin } from './origin';

const me = { id: 'mu-1', email: 'a@x.com', fullName: 'Ahmad', role: 'ccr' };
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : String(e)));

beforeEach(() => {
  resetDb();
  m.callerJobAccess.mockResolvedValue('OK');
});

describe('createOriginSchema', () => {
  it('exactly one of job, recovery or plate', () => {
    expect(createOriginSchema.safeParse({ jobId: 'j1' }).success).toBe(true);
    expect(createOriginSchema.safeParse({ recoveryId: 'b1' }).success).toBe(true);
    expect(createOriginSchema.safeParse({ vehicleNo: 'SBA1234A' }).success).toBe(true);
    expect(createOriginSchema.safeParse({}).success).toBe(false);
    expect(createOriginSchema.safeParse({ jobId: 'j1', vehicleNo: 'SBA1234A' }).success).toBe(false);
    expect(createOriginSchema.safeParse({ jobId: '../x' }).success).toBe(false);
  });
});

describe('resolveCreateOrigin', () => {
  it('a job the caller is assigned to: plate comes from the job, not the client', async () => {
    onSql(/FROM fc_detailing_jobs/, [{ vehicle_number: ' sba1234a ' }]);
    expect(await resolveCreateOrigin({ jobId: 'j1' }, me)).toEqual({ origin: { kind: 'JOB', id: 'j1' }, vehicleNo: 'SBA1234A' });
  });

  it('someone else’s job or a missing job is NOT_FOUND', async () => {
    onSql(/FROM fc_detailing_jobs/, [{ vehicle_number: 'SBA1234A' }]);
    m.callerJobAccess.mockResolvedValue('NOT_ASSIGNED');
    expect(await code(resolveCreateOrigin({ jobId: 'j1' }, me))).toBe('NOT_FOUND');
    onSql(/FROM fc_detailing_jobs/, []);
    m.callerJobAccess.mockResolvedValue('OK');
    expect(await code(resolveCreateOrigin({ jobId: 'j2' }, me))).toBe('NOT_FOUND');
  });

  it('an ACCIDENT recovery from the shared pool; a breakdown is refused', async () => {
    onSql(/FROM breakdown_cases/, [{ vehicle_number: 'SBA1234A', incident_type: 'ACCIDENT' }]);
    expect(await resolveCreateOrigin({ recoveryId: 'b1' }, me)).toEqual({ origin: { kind: 'RECOVERY', id: 'b1' }, vehicleNo: 'SBA1234A' });
    onSql(/FROM breakdown_cases/, [{ vehicle_number: 'SBA1234A', incident_type: 'BREAKDOWN' }]);
    expect(await code(resolveCreateOrigin({ recoveryId: 'b1' }, me))).toBe('INVALID');
  });

  it('a standalone plate must be on the fleet list', async () => {
    onSql(/FROM fc_fleet_listing/, [{ vehicle_no: 'SBA1234A' }]);
    expect(await resolveCreateOrigin({ vehicleNo: 'sba 1234a' }, me)).toEqual({ origin: { kind: 'STANDALONE' }, vehicleNo: 'SBA1234A' });
    expect(callsMatching(/FROM fc_fleet_listing/)[0].inputs.vn).toBe('SBA1234A');
    onSql(/FROM fc_fleet_listing/, []);
    expect(await code(resolveCreateOrigin({ vehicleNo: 'SBA1234A' }, me))).toBe('INVALID');
  });
});
