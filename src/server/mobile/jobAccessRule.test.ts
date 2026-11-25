import { describe, expect, it } from 'vitest';
import { isCallerAssignedToJob, JOB_ACCESS_COLUMNS, type JobAccessRow } from './jobAccessRule';

const row = (over: Partial<JobAccessRow> = {}): JobAccessRow => ({
  workshop_scopes: null, pick_up_by: null, attended_by: null, completed_by: null, caller_dispatched: 0, ...over,
});
const ravi = { id: 'mu-1', email: 'Ravi@x.com', fullName: 'Ravi Kumar', role: 'ccr' };
const pairs = (...p: object[]) => JSON.stringify(p.map((x, i) => ({ seq: i + 1, workshop: 'D', ...x })));

describe('isCallerAssignedToJob', () => {
  it('pair email beats name; foreign email rejects even with a matching name', () => {
    expect(isCallerAssignedToJob(row({ workshop_scopes: pairs({ ccrEmail: 'ravi@x.com' }) }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ workshop_scopes: pairs({ ccr: 'Ravi Kumar', ccrEmail: 'tan@x.com' }) }), ravi)).toBe(false);
  });

  it('legacy name pair, pick up / attended / completed by', () => {
    expect(isCallerAssignedToJob(row({ workshop_scopes: pairs({ ccr: 'ravi kumar' }) }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ pick_up_by: 'RAVI KUMAR' }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ attended_by: 'Tan, Ravi Kumar' }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ completed_by: 'Ravi Kumar' }), ravi)).toBe(true);
  });

  it('open dispatch counts only while no pair is attributed', () => {
    expect(isCallerAssignedToJob(row({ caller_dispatched: 1 }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ caller_dispatched: true, workshop_scopes: pairs({}) }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ caller_dispatched: 1, workshop_scopes: pairs({ ccrEmail: 'tan@x.com' }) }), ravi)).toBe(false);
  });

  it('recovery job: the SRT its breakdown case is dispatched to holds it, even with a pair stamped to someone else', () => {
    const stamped = pairs({ ccrEmail: 'tan@x.com' });
    expect(isCallerAssignedToJob(row({ caller_recovery_dispatch: 1, workshop_scopes: stamped }), ravi)).toBe(true);
    expect(isCallerAssignedToJob(row({ caller_recovery_dispatch: 0, workshop_scopes: stamped }), ravi)).toBe(false);
  });

  it('recovery dispatch column: BREAKDOWN slot only, live dispatches only, on the caller', () => {
    expect(JOB_ACCESS_COLUMNS).toMatch(/time_slot[\s\S]*'BREAKDOWN'[\s\S]*AS caller_recovery_dispatch/);
    expect(JOB_ACCESS_COLUMNS).toContain("d.status NOT IN ('CANCELLED', 'COMPLETED')");
    expect(JOB_ACCESS_COLUMNS).toContain('bc.source_detailing_job_id = j.id');
  });

  it('admins and branch managers see every job', () => {
    expect(isCallerAssignedToJob(row(), { ...ravi, role: 'super_admin' })).toBe(true);
    expect(isCallerAssignedToJob(row(), { ...ravi, role: 'branch_manager' })).toBe(true);
  });

  it('rejects unrelated callers and nameless callers on name-only rows', () => {
    expect(isCallerAssignedToJob(row({ pick_up_by: 'Tan' }), ravi)).toBe(false);
    expect(isCallerAssignedToJob(row({ pick_up_by: 'x' }), { id: 'm', email: '', fullName: '' })).toBe(false);
  });

  it('dispatch subquery is parameterised on the caller', () => {
    expect(JOB_ACCESS_COLUMNS).toContain('d.mobile_user_id = @jobAccessMe');
    expect(JOB_ACCESS_COLUMNS).toContain("d.status <> 'CANCELLED'");
  });
});
