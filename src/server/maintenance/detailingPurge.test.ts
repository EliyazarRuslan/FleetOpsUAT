import { describe, expect, it, vi } from 'vitest';
import {
  extractUploadUrls,
  PURGE_STEPS,
  purgeCreateSql,
  purgeFillSql,
  runDetailingPurge,
  type PurgeExecutor,
} from './detailingPurge';

const tableOrder = () => PURGE_STEPS.map((s) => s.table);
const before = (a: string, b: string) => {
  const order = tableOrder();
  return order.lastIndexOf(a) < order.indexOf(b);
};

describe('extractUploadUrls', () => {
  it('finds every /uploads/ path in any text column, including JSON', () => {
    const urls = extractUploadUrls([
      { id: 'j1', photo_urls: '["/uploads/breakdown-photos/u1/a.jpg","/uploads/breakdown-photos/u1/b.jpg"]' },
      { pdf_url: '/uploads/voucher-forms/48/x.pdf', signatures: '[{"url":"/uploads/sig/1.png","name":"A"}]' },
      { n: 5, d: new Date(), none: null, other: 'https://evil.test/uploads/z.jpg' },
    ]);
    expect([...urls].sort()).toEqual([
      '/uploads/breakdown-photos/u1/a.jpg', '/uploads/breakdown-photos/u1/b.jpg',
      '/uploads/sig/1.png', '/uploads/voucher-forms/48/x.pdf',
    ]);
  });
});

describe('PURGE_STEPS', () => {
  it('deletes children before their parents', () => {
    expect(before('fc_runner_submission_deltas', 'fc_runner_submissions')).toBe(true);
    expect(before('fc_runner_submissions', 'fc_runner_tokens')).toBe(true);
    expect(before('fc_runner_token_events', 'fc_runner_tokens')).toBe(true);
    expect(before('fc_breakdown_submissions', 'fc_runner_tokens')).toBe(true);
    expect(before('detailing_report_photos', 'detailing_reports')).toBe(true);
    expect(before('fc_vehicle_condition_marks', 'fc_vehicle_conditions')).toBe(true);
    expect(before('fc_vehicle_condition_photos', 'fc_vehicle_conditions')).toBe(true);
    expect(before('fc_vehicle_conditions', 'fc_vehicle_voucher_forms')).toBe(true);
    expect(before('fc_vehicle_reading_photos', 'fc_vehicle_readings')).toBe(true);
    expect(before('fc_workflow_actions', 'fc_workflow_instances')).toBe(true);
    expect(before('breakdown_report_photos', 'breakdown_reports')).toBe(true);
    expect(before('breakdown_reports', 'breakdown_cases')).toBe(true);
    expect(tableOrder().at(-1)).toBe('fc_detailing_jobs');
  });

  it('never deletes vehicle status, replacement events or call intakes — only unlinks them', () => {
    for (const t of ['vehicle_statuses', 'fc_replacement_events', 'fc_call_intakes', 'fc_accident_cases']) {
      const steps = PURGE_STEPS.filter((s) => s.table === t);
      expect(steps.length, t).toBeGreaterThan(0);
      expect(steps.every((s) => s.kind === 'unlink'), t).toBe(true);
    }
  });

  it('builds the id lists from the cutoff parameter only — no value is pasted into SQL', () => {
    expect(purgeFillSql()).toContain('created_at < CAST(@before AS datetime2)');
    expect(purgeCreateSql()).toContain('COLLATE DATABASE_DEFAULT');
    expect(purgeCreateSql()).not.toContain('@before');
    for (const step of PURGE_STEPS) expect(step.where).not.toMatch(/'\d{4}-\d{2}-\d{2}'/);
  });
});

/** A fake connection: every DELETE/UPDATE reports 2 rows, selects return the given rows. */
function fakeExecutor(opts: { tables?: string[]; rowsFor?: (sql: string) => Record<string, unknown>[] } = {}) {
  const calls: string[] = [];
  const exec = {
    query: vi.fn(async (text: string) => {
      calls.push(text);
      if (text.includes('INFORMATION_SCHEMA.TABLES')) {
        const all = opts.tables ?? [...PURGE_STEPS.map((s) => s.table), 'fc_accident_attachments'];
        return { recordset: all.map((name) => ({ name })), rowsAffected: [0] };
      }
      if (/^\s*(DELETE|UPDATE)/.test(text)) return { recordset: [], rowsAffected: [2] };
      if (text.includes('SELECT COUNT(*) AS n FROM #pj')) return { recordset: [{ n: 405 }], rowsAffected: [1] };
      return { recordset: opts.rowsFor?.(text) ?? [], rowsAffected: [0] };
    }),
    batch: vi.fn(async (text: string) => {
      calls.push(text);
    }),
  } as unknown as PurgeExecutor;
  return { exec, calls };
}

describe('runDetailingPurge', () => {
  it('dry run: runs every step, reports the counts, and rolls back — no file is touched', async () => {
    const { exec, calls } = fakeExecutor();
    const finish = vi.fn();
    const removeFile = vi.fn();
    const report = await runDetailingPurge(exec, { before: '2026-11-30', execute: false, finish, removeFile });
    expect(report.jobs).toBe(405);
    expect(report.committed).toBe(false);
    expect(finish).toHaveBeenCalledWith('rollback');
    expect(removeFile).not.toHaveBeenCalled();
    expect(report.steps.find((s) => s.table === 'fc_detailing_jobs')?.rows).toBe(2);
    expect(calls.findIndex((c) => c.includes('DELETE FROM fc_detailing_jobs'))).toBeGreaterThan(
      calls.findIndex((c) => c.includes('DELETE FROM fc_runner_submissions')),
    );
  });

  it('execute: commits, then removes only the files nothing kept still uses', async () => {
    const { exec } = fakeExecutor({
      rowsFor: (sql) => {
        // Rows about to be deleted carry two files; a kept row (scanned after the deletes) still uses one.
        if (sql.startsWith('SELECT * FROM fc_detailing_jobs WHERE')) return [{ photo_urls: '["/uploads/a.jpg","/uploads/shared.jpg"]' }];
        if (sql.startsWith('SELECT * FROM fc_accident_attachments')) return [{ url: '/uploads/shared.jpg' }];
        return [];
      },
    });
    const order: string[] = [];
    const finish = vi.fn(async (how: string) => { order.push(how); });
    const removeFile = vi.fn(async (url: string) => { order.push(`remove ${url}`); return 'sharepoint' as const; });
    const report = await runDetailingPurge(exec, { before: '2026-11-30', execute: true, finish, removeFile });
    expect(report.committed).toBe(true);
    expect(order).toEqual(['commit', 'remove /uploads/a.jpg']);
    expect(report.files).toEqual({ found: 2, keptInUse: 1, removed: 1, failed: [] });
  });

  it('a file that cannot be removed is listed, never stops the run', async () => {
    const { exec } = fakeExecutor({
      rowsFor: (sql) => (sql.startsWith('SELECT * FROM fc_detailing_jobs WHERE') ? [{ photo_urls: '["/uploads/a.jpg"]' }] : []),
    });
    const removeFile = vi.fn(async () => { throw new Error('Graph 503'); });
    const report = await runDetailingPurge(exec, { before: '2026-11-30', execute: true, finish: vi.fn(), removeFile });
    expect(report.files.failed).toEqual([{ url: '/uploads/a.jpg', error: 'Graph 503' }]);
  });

  it('skips a table this database does not have, and says so', async () => {
    const { exec, calls } = fakeExecutor({ tables: PURGE_STEPS.map((s) => s.table).filter((t) => t !== 'fc_early_start_decisions') });
    const report = await runDetailingPurge(exec, { before: '2026-11-30', execute: false, finish: vi.fn(), removeFile: vi.fn() });
    expect(report.steps.find((s) => s.table === 'fc_early_start_decisions')?.rows).toBeNull();
    expect(calls.some((c) => c.includes('fc_early_start_decisions'))).toBe(false);
  });

  it('refuses a cutoff that is not a plain date', async () => {
    const { exec } = fakeExecutor();
    await expect(runDetailingPurge(exec, { before: "2026-11-30'; DROP TABLE x;--", execute: false, finish: vi.fn(), removeFile: vi.fn() }))
      .rejects.toThrow('before must be YYYY-MM-DD');
  });
});

/**
 * SQL Server scoping, as mssql 12 uses it: EVERY `request.query()` runs as
 * sp_executesql (with or without parameters), and a #temp table created
 * inside it is dropped when that call ends; only `request.batch()` sends a
 * plain batch whose #tables live for the whole session. sp_executesql still
 * sees the session's tables. (PROD dry runs 2026-11-30 failed with
 * "Invalid object name '#pj'" — first with CREATE + INSERT in one
 * parameterised query, then with CREATE in its own parameterless query.)
 */
function scopedExecutor() {
  const session = new Set<string>();
  const check = (text: string, extra: readonly string[]) => {
    const visible = new Set([...session, ...extra]);
    for (const used of text.matchAll(/(?:FROM|INTO) (#\w+)/g)) {
      if (!visible.has(used[1])) throw new Error(`Invalid object name '${used[1]}'.`);
    }
  };
  const created = (text: string) => [...text.matchAll(/CREATE TABLE (#\w+)/g)].map((m) => m[1]);
  const exec = {
    query: vi.fn(async (text: string) => {
      check(text, created(text)); // dropped again when this sp_executesql call ends
      if (text.includes('INFORMATION_SCHEMA.TABLES')) return { recordset: [], rowsAffected: [0] };
      if (text.includes('SELECT COUNT(*) AS n FROM #pj')) return { recordset: [{ n: 0 }], rowsAffected: [1] };
      return { recordset: [], rowsAffected: [0] };
    }),
    batch: vi.fn(async (text: string) => {
      const made = created(text);
      check(text, made);
      for (const t of made) session.add(t);
    }),
  } as unknown as PurgeExecutor;
  return { exec };
}

describe('runDetailingPurge — temp tables outlive sp_executesql', () => {
  it('creates the id lists in a plain batch, then fills them with the cutoff', async () => {
    const { exec } = scopedExecutor();
    const report = await runDetailingPurge(exec, { before: '2026-11-30', execute: false, finish: vi.fn(), removeFile: vi.fn() });
    expect(report.jobs).toBe(0);
    const batches = (exec.batch as unknown as { mock: { calls: [string][] } }).mock.calls;
    expect(batches).toHaveLength(1);
    expect(batches[0][0]).toContain('CREATE TABLE #pj');
    expect(batches[0][0]).not.toContain('@before');
    const calls = (exec.query as unknown as { mock: { calls: [string, { before?: string }?][] } }).mock.calls;
    expect(calls.some(([text]) => text.includes('CREATE TABLE'))).toBe(false);
    const withCutoff = calls.filter(([, p]) => p?.before);
    expect(withCutoff).toHaveLength(1);
    expect(withCutoff[0][0]).toContain('created_at < CAST(@before AS datetime2)');
  });

  it('fails the way PROD did if the id lists were created through query()', async () => {
    const { exec } = scopedExecutor();
    await exec.query(purgeCreateSql());
    await expect(exec.query(purgeFillSql(), { before: '2026-11-30' })).rejects.toThrow("Invalid object name '#pj'.");
  });
});

/**
 * Every foreign key on PROD that points at a table the purge deletes from
 * (sys.foreign_keys, read-only, 2026-11-30) as [child, parent]. NO ACTION keys
 * fail the delete when the parent goes first (PROD dry run: FK_vcp_mark).
 */
const PROD_FOREIGN_KEYS: readonly [child: string, parent: string, name: string][] = [
  ['breakdown_reports', 'breakdown_cases', 'fk_breakdown_reports_case'],
  ['exception_items', 'breakdown_cases', 'exception_items_breakdown_case_id_fkey'],
  ['photos', 'breakdown_cases', 'photos_breakdown_case_id_fkey'],
  ['breakdown_report_photos', 'breakdown_reports', 'fk_breakdown_report_photos_report'],
  ['detailing_report_photos', 'detailing_reports', 'fk_detailing_report_photos_report'],
  ['fc_runner_submission_photos', 'fc_breakdown_submissions', 'fk_rsp_breakdown_sub'],
  ['fc_runner_submission_deltas', 'fc_runner_submissions', 'FK_rsd_submission'],
  ['fc_runner_submission_photos', 'fc_runner_submissions', 'fk_rsp_sub'],
  ['fc_breakdown_submissions', 'fc_runner_tokens', 'fk_bs_token_nullable'],
  ['fc_runner_submissions', 'fc_runner_tokens', 'fk_rs_token_nullable'],
  ['fc_runner_token_events', 'fc_runner_tokens', 'fk_runner_events_token'],
  ['fc_vehicle_condition_photos', 'fc_vehicle_condition_marks', 'FK_vcp_mark'],
  ['fc_vehicle_condition_marks', 'fc_vehicle_conditions', 'FK_vcm_condition'],
  ['fc_vehicle_condition_photos', 'fc_vehicle_conditions', 'FK_vcp_condition'],
  ['fc_vehicle_conditions', 'fc_vehicle_voucher_forms', 'FK_vc_voucher'],
  ['fc_workflow_actions', 'fc_workflow_instances', 'FK_wf_actions_instance'],
];

describe('PURGE_STEPS — foreign keys', () => {
  const deleteAt = (table: string) => PURGE_STEPS.findIndex((s) => s.kind === 'delete' && s.table === table);

  it.each(PROD_FOREIGN_KEYS)('deletes %s before %s (%s)', (child, parent) => {
    expect(deleteAt(child)).toBeGreaterThanOrEqual(0);
    expect(deleteAt(parent)).toBeGreaterThanOrEqual(0);
    expect(deleteAt(child)).toBeLessThan(deleteAt(parent));
  });

  it('removes condition photos that hang on a purged mark, not only on a purged condition', () => {
    const photos = PURGE_STEPS.find((s) => s.table === 'fc_vehicle_condition_photos');
    expect(photos?.where).toContain('mark_id IN (SELECT id FROM fc_vehicle_condition_marks WHERE condition_id IN (SELECT id FROM #pc))');
  });
});
