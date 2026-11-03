import { describe, expect, it } from 'vitest';
import { buildCompletedJobsSql, mapCompletedJobRow, type CompletedJobRow } from './completedJobsQuery';

const where = "j.status = 'COMPLETED' AND j.job_date >= @from";

describe('buildCompletedJobsSql', () => {
  const { listSql, countSql } = buildCompletedJobsSql(where);

  it('never row-multiplies jobs with a plain LEFT JOIN to fc_runner_submissions', () => {
    expect(listSql).not.toMatch(/LEFT\s+JOIN\s+fc_runner_submissions/i);
    expect(countSql).not.toMatch(/JOIN\s+fc_runner_submissions/i);
  });

  it('aggregates submissions per job with OUTER APPLY', () => {
    expect(listSql).toMatch(/OUTER\s+APPLY/i);
    expect(listSql).toMatch(/WHERE\s+rs\.job_id\s*=\s*j\.id/i);
    expect(listSql).toMatch(/MIN\(rs\.id\)\s+AS\s+submission_id/i);
    expect(listSql).toMatch(/SUM\(rs\.trip_allowance_total\)\s+AS\s+trip_allowance_total/i);
    expect(listSql).toMatch(/COUNT\(\*\)\s+AS\s+submission_count/i);
    expect(listSql).toMatch(/s\.approval_status\s+AS\s+approval_status/i);
  });

  it('collapses mixed approval statuses to the least advanced (PENDING first)', () => {
    expect(listSql).toMatch(/WHEN 'PENDING' THEN 0/);
    expect(listSql).toMatch(/WHEN 'REJECTED' THEN 1/);
    expect(listSql).toMatch(/WHEN 'APPROVED' THEN 2/);
  });

  it('counts jobs, not join rows, for pagination', () => {
    expect(countSql).toMatch(/COUNT\(\*\)\s+AS\s+cnt\s+FROM\s+fc_detailing_jobs\s+j\s+WHERE/i);
    expect(countSql).toContain(where);
  });

  it('shows the reopen requester as a name when a numeric user id is stored', () => {
    expect(listSql).toContain('LEFT JOIN users ru ON ru.id = TRY_CAST(j.reopen_requested_by AS INT)');
    expect(listSql).toContain(
      "COALESCE(NULLIF(LTRIM(RTRIM(ru.full_name)), ''), ru.email, NULLIF(LTRIM(RTRIM(j.reopen_requested_by)), '')) AS reopen_requested_by",
    );
  });

  it('sorts on a unique key so OFFSET paging never repeats or skips a job', () => {
    // Bulk updates leave several jobs with the same updated_at; ordering on
    // that alone lets SQL Server return a tied job on two pages.
    expect(listSql).toMatch(/ORDER BY t\.completed_at DESC,\s*t\.id DESC/);
  });

  it('pages the list with bound offset/pageSize params', () => {
    expect(listSql).toContain(where);
    expect(listSql).toMatch(/OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY/);
  });
});

describe('mapCompletedJobRow', () => {
  const base: CompletedJobRow = {
    id: 'J1', job_date: '2026-10-01', time_slot: 'AM', vehicle_number: 'PD2784Y',
    vehicle_model: 'Corolla', company: 'ACME', job_pic: 'Ann', job_scope: 'Detailing',
    pick_up_by: null, detail_id: 'D1', task_status: null, runner_status: 'DONE',
    completed_at: new Date('2026-10-01T02:00:00Z'), submission_id: 7,
    trip_allowance_total: '25.50' as unknown as number, approval_status: 'PENDING',
    submission_count: 2, source: 'DETAILING', reopen_status: null, reopen_requested_by: null,
  };

  it('maps to the existing camelCase shape plus submissionCount', () => {
    expect(mapCompletedJobRow(base)).toEqual({
      id: 'J1', jobDate: '2026-10-01', timeSlot: 'AM', vehicleNumber: 'PD2784Y',
      vehicleModel: 'Corolla', company: 'ACME', jobPic: 'Ann', jobScope: 'Detailing',
      pickUpBy: null, detailId: 'D1', taskStatus: null, runnerStatus: 'DONE',
      completedAt: '2026-10-01T02:00:00.000Z', submissionId: 7, tripAllowanceTotal: 25.5,
      claimApprovalStatus: 'PENDING', submissionCount: 2, source: 'DETAILING',
      reopenStatus: null, reopenRequestedBy: null,
    });
  });

  it('handles jobs with no submissions', () => {
    const r = mapCompletedJobRow({
      ...base, submission_id: null, trip_allowance_total: null, approval_status: null,
      submission_count: 0, completed_at: '2026-10-01 10:00:00',
    });
    expect(r.submissionId).toBeNull();
    expect(r.tripAllowanceTotal).toBeNull();
    expect(r.claimApprovalStatus).toBeNull();
    expect(r.submissionCount).toBe(0);
    expect(r.completedAt).toBe('2026-10-01 10:00:00');
  });
});
