/**
 * Purge detailing jobs created before a cutoff — "start fresh" (Eliyazar,
 * 2026-11-30). Deletes each job with everything recorded against it: reports,
 * claims and incentives, dispatches, phone tokens, readings, vouchers and
 * their damage marks, history, location pings, workshop mirror rows, and the
 * breakdown cases raised from those jobs. Vehicle status, replacement events,
 * call intakes and accident cases are only UNLINKED: vehicle status follows
 * the Data Load sheets, not jobs.
 *
 * Nothing in the database cascades from a detailing job (every link is a
 * plain id column), so every linked table is listed here, children first.
 * Some child tables DO carry foreign keys to each other (PROD_FOREIGN_KEYS in
 * the test lists them); the order must delete each child before its parent.
 *
 * Safety:
 *  - Everything runs in ONE transaction. A dry run performs the deletes, counts
 *    them, scans what would remain, then ROLLS BACK — exact numbers, no change.
 *  - Uploaded files (photos, voucher PDFs, signatures) are removed only after
 *    the commit, and only when no kept row still mentions them.
 *  - The cutoff is the only input and is bound as a parameter.
 */

/** Minimal connection the purge needs; the script binds it to a transaction. */
export interface PurgeExecutor {
  /**
   * A statement sent through sp_executesql (mssql's `request.query()` always
   * is, with or without parameters). A #table created here is gone when it ends.
   */
  query<T = Record<string, unknown>>(text: string, params?: { before?: string }): Promise<{ recordset: T[]; rowsAffected: number[] }>;
  /** A plain batch (mssql's `request.batch()`), no parameters: #tables made here live for the session. */
  batch(text: string): Promise<unknown>;
}

export interface PurgeStep {
  table: string;
  kind: 'delete' | 'unlink';
  /** WHERE clause over the id lists built by {@link purgeCreateSql} / {@link purgeFillSql}. Constants only. */
  where: string;
  /** For unlink: the SET clause that clears the link. */
  set?: string;
}

/**
 * The id lists every step selects from, as session temp tables. Must run as
 * a plain batch ({@link PurgeExecutor.batch}): mssql sends every
 * `request.query()` through sp_executesql — parameters or not — and a #table
 * created inside that is dropped when it ends ("Invalid object name '#pj'",
 * PROD dry runs 2026-11-30). String id columns use the database collation
 * (tempdb's can differ).
 */
export function purgeCreateSql(): string {
  const s = 'NVARCHAR(100) COLLATE DATABASE_DEFAULT';
  return `
    CREATE TABLE #pj (id ${s} PRIMARY KEY);
    CREATE TABLE #pb (id ${s} PRIMARY KEY);
    CREATE TABLE #pt (token VARCHAR(64) COLLATE DATABASE_DEFAULT PRIMARY KEY);
    CREATE TABLE #ps (id INT PRIMARY KEY);
    CREATE TABLE #pdr (id ${s} PRIMARY KEY);
    CREATE TABLE #pv (id INT PRIMARY KEY);
    CREATE TABLE #pc (id ${s} PRIMARY KEY);
    CREATE TABLE #pr (id ${s} PRIMARY KEY);
    CREATE TABLE #pw (id INT PRIMARY KEY);
    CREATE TABLE #pbr (id ${s} PRIMARY KEY);
  `;
}

/** Fills the id lists from the cutoff (@before). Runs after {@link purgeCreateSql}; sp_executesql sees the session's tables. */
export function purgeFillSql(): string {
  return `
    INSERT INTO #pj SELECT id FROM fc_detailing_jobs WHERE created_at < CAST(@before AS datetime2);
    INSERT INTO #pb SELECT id FROM breakdown_cases WHERE source_detailing_job_id IN (SELECT id FROM #pj);
    INSERT INTO #pt SELECT token FROM fc_runner_tokens WHERE job_id IN (SELECT id FROM #pj);
    INSERT INTO #ps SELECT id FROM fc_runner_submissions WHERE job_id IN (SELECT id FROM #pj) OR token IN (SELECT token FROM #pt);
    INSERT INTO #pdr SELECT id FROM detailing_reports WHERE detailing_job_id IN (SELECT id FROM #pj);
    INSERT INTO #pv SELECT id FROM fc_vehicle_voucher_forms WHERE job_id IN (SELECT id FROM #pj);
    INSERT INTO #pc SELECT id FROM fc_vehicle_conditions WHERE job_id IN (SELECT id FROM #pj) OR voucher_id IN (SELECT id FROM #pv);
    INSERT INTO #pr SELECT DISTINCT client_reading_id FROM fc_vehicle_readings WHERE job_id IN (SELECT id FROM #pj) AND client_reading_id IS NOT NULL;
    INSERT INTO #pw SELECT id FROM fc_workflow_instances WHERE object_id IN (SELECT id FROM #pj);
    INSERT INTO #pbr SELECT id FROM breakdown_reports WHERE breakdown_case_id IN (SELECT id FROM #pb);
  `;
}

const J = '(SELECT id FROM #pj)';
const B = '(SELECT id FROM #pb)';

/** In order: unlinks first, then children before parents, the jobs last. */
export const PURGE_STEPS: readonly PurgeStep[] = [
  // Kept records — only their link to a purged job / case is cleared.
  { table: 'vehicle_statuses', kind: 'unlink', set: 'breakdown_case_id = NULL', where: `breakdown_case_id IN ${B}` },
  { table: 'vehicle_statuses', kind: 'unlink', set: 'job_id = NULL', where: `job_id IN ${J}` },
  { table: 'fc_replacement_events', kind: 'unlink', set: 'breakdown_case_id = NULL', where: `breakdown_case_id IN ${B}` },
  { table: 'fc_call_intakes', kind: 'unlink', set: 'outcome_breakdown_id = NULL', where: `outcome_breakdown_id IN ${B}` },
  { table: 'fc_accident_cases', kind: 'unlink', set: 'workshop_job_id = NULL', where: `workshop_job_id IN ${J}` },

  // Claims, incentives and the runner token flow.
  { table: 'fc_runner_submission_deltas', kind: 'delete', where: 'submission_id IN (SELECT id FROM #ps)' },
  { table: 'fc_runner_submission_photos', kind: 'delete', where: `submission_id IN (SELECT id FROM #ps) OR breakdown_submission_id IN (SELECT id FROM fc_breakdown_submissions WHERE token IN (SELECT token FROM #pt) OR breakdown_id IN ${B})` },
  { table: 'fc_runner_submissions', kind: 'delete', where: 'id IN (SELECT id FROM #ps)' },
  { table: 'fc_breakdown_submissions', kind: 'delete', where: `token IN (SELECT token FROM #pt) OR breakdown_id IN ${B}` },
  { table: 'fc_runner_token_events', kind: 'delete', where: 'token IN (SELECT token FROM #pt)' },
  { table: 'fc_runner_tokens', kind: 'delete', where: 'token IN (SELECT token FROM #pt)' },
  { table: 'fc_incentives', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_early_start_decisions', kind: 'delete', where: `job_id IN ${J}` },

  // Filed reports.
  { table: 'detailing_report_photos', kind: 'delete', where: 'detailing_report_id IN (SELECT id FROM #pdr)' },
  { table: 'detailing_reports', kind: 'delete', where: 'id IN (SELECT id FROM #pdr)' },

  // Vouchers, damage marking, dashboard readings.
  // Photos before marks: a photo's mark_id points at its mark (FK_vcp_mark).
  { table: 'fc_vehicle_condition_photos', kind: 'delete', where: 'condition_id IN (SELECT id FROM #pc) OR mark_id IN (SELECT id FROM fc_vehicle_condition_marks WHERE condition_id IN (SELECT id FROM #pc))' },
  { table: 'fc_vehicle_condition_marks', kind: 'delete', where: 'condition_id IN (SELECT id FROM #pc)' },
  { table: 'fc_vehicle_conditions', kind: 'delete', where: 'id IN (SELECT id FROM #pc)' },
  { table: 'fc_vehicle_voucher_forms', kind: 'delete', where: 'id IN (SELECT id FROM #pv)' },
  { table: 'fc_vehicle_reading_photos', kind: 'delete', where: 'client_reading_id IN (SELECT id FROM #pr)' },
  { table: 'fc_vehicle_readings', kind: 'delete', where: `job_id IN ${J}` },

  // Job history, dispatch, tracking and side records.
  { table: 'fc_detailing_job_actions', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_detailing_job_moves', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_location_pings', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_mobile_dispatches', kind: 'delete', where: `(case_type = 'DETAILING' AND case_id IN ${J}) OR (case_type = 'BREAKDOWN' AND case_id IN ${B})` },
  { table: 'fc_workflow_actions', kind: 'delete', where: 'instance_id IN (SELECT id FROM #pw)' },
  { table: 'fc_workflow_instances', kind: 'delete', where: 'id IN (SELECT id FROM #pw)' },
  { table: 'workshop_jobs', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'vehicle_events', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_vehicle_custody', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_replacement_assignments', kind: 'delete', where: `job_id IN ${J}` },
  { table: 'fc_cce_followups', kind: 'delete', where: `job_id IN ${J} OR breakdown_id IN ${B}` },
  { table: 'fc_customer_claim_photos', kind: 'delete', where: `claim_id IN (SELECT id FROM fc_customer_claims WHERE job_id IN ${J} OR breakdown_id IN ${B})` },
  { table: 'fc_customer_claims', kind: 'delete', where: `job_id IN ${J} OR breakdown_id IN ${B}` },
  { table: 'fc_customer_charges', kind: 'delete', where: `job_id IN ${J} OR breakdown_id IN ${B}` },
  { table: 'fc_vouchers', kind: 'delete', where: `job_id IN ${J} OR breakdown_id IN ${B}` },
  { table: 'exception_items', kind: 'delete', where: `job_id IN ${J} OR breakdown_case_id IN ${B}` },

  // Breakdown cases raised from the purged jobs.
  { table: 'breakdown_report_photos', kind: 'delete', where: 'breakdown_report_id IN (SELECT id FROM #pbr)' },
  { table: 'breakdown_reports', kind: 'delete', where: 'id IN (SELECT id FROM #pbr)' },
  { table: 'photos', kind: 'delete', where: `breakdown_case_id IN ${B}` },
  { table: 'fc_breakdown_prefills', kind: 'delete', where: `breakdown_case_id IN ${B}` },
  { table: 'fc_tow_dispatches', kind: 'delete', where: `breakdown_id IN ${B}` },
  { table: 'breakdown_cases', kind: 'delete', where: `id IN ${B}` },

  // The jobs themselves.
  { table: 'fc_detailing_jobs', kind: 'delete', where: `id IN ${J}` },
];

/**
 * Tables scanned AFTER the deletes for files still in use: every purged
 * table's remaining rows, plus records that may reuse a job's photos.
 */
const KEEP_SCAN_EXTRA = ['fc_accident_attachments', 'fc_accident_reports', 'fc_accident_events', 'breakdown_cases'];

const UPLOAD_PATH = /\/uploads\/[^"'\s,\]\\)}]+/g;

/** Every app upload path (`/uploads/…`) mentioned in the rows' text — plain columns and JSON alike. */
export function extractUploadUrls(rows: readonly Record<string, unknown>[]): Set<string> {
  const out = new Set<string>();
  for (const row of rows) {
    for (const value of Object.values(row)) {
      if (typeof value !== 'string') continue;
      for (const match of value.matchAll(UPLOAD_PATH)) {
        // A path inside a full URL to another host is not ours.
        const at = match.index ?? 0;
        if (at > 0 && /[a-z0-9.-]$/i.test(value.slice(0, at))) continue;
        out.add(match[0]);
      }
    }
  }
  return out;
}

export interface PurgeStepReport {
  table: string;
  kind: PurgeStep['kind'];
  /** Rows deleted / unlinked; null when this database has no such table. */
  rows: number | null;
}

export interface PurgeReport {
  before: string;
  jobs: number;
  committed: boolean;
  steps: PurgeStepReport[];
  files: { found: number; keptInUse: number; removed: number; failed: { url: string; error: string }[] };
}

export interface PurgeOptions {
  /** Jobs created before this day (YYYY-MM-DD, Singapore wall time as stored). */
  before: string;
  /** false = dry run: everything is done inside the transaction, then rolled back. */
  execute: boolean;
  /** Ends the transaction the executor runs in. */
  finish: (how: 'commit' | 'rollback') => Promise<void> | void;
  /** Removes one upload (SharePoint item + mapping, or the disk file). Called only after commit. */
  removeFile: (appUrl: string) => Promise<unknown>;
}

async function existingTables(exec: PurgeExecutor): Promise<Set<string>> {
  const res = await exec.query<{ name: string }>(`SELECT TABLE_NAME AS name FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'`);
  return new Set(res.recordset.map((r) => r.name));
}

export async function runDetailingPurge(exec: PurgeExecutor, opts: PurgeOptions): Promise<PurgeReport> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.before)) throw new Error('before must be YYYY-MM-DD');
  const tables = await existingTables(exec);
  await exec.batch(purgeCreateSql());
  await exec.query(purgeFillSql(), { before: opts.before });
  const jobs = Number((await exec.query<{ n: number }>('SELECT COUNT(*) AS n FROM #pj')).recordset[0]?.n ?? 0);

  const candidates = new Set<string>();
  const steps: PurgeStepReport[] = [];
  for (const step of PURGE_STEPS) {
    if (!tables.has(step.table)) {
      steps.push({ table: step.table, kind: step.kind, rows: null });
      continue;
    }
    if (step.kind === 'delete') {
      const doomed = await exec.query(`SELECT * FROM ${step.table} WHERE ${step.where}`);
      for (const url of extractUploadUrls(doomed.recordset)) candidates.add(url);
      const res = await exec.query(`DELETE FROM ${step.table} WHERE ${step.where}`);
      steps.push({ table: step.table, kind: step.kind, rows: res.rowsAffected[0] ?? 0 });
    } else {
      const res = await exec.query(`UPDATE ${step.table} SET ${step.set} WHERE ${step.where}`);
      steps.push({ table: step.table, kind: step.kind, rows: res.rowsAffected[0] ?? 0 });
    }
  }

  // What remains (inside the same transaction) still mentions these files: keep them.
  const keptInUse = new Set<string>();
  const scan = [...new Set([...PURGE_STEPS.map((s) => s.table), ...KEEP_SCAN_EXTRA])].filter((t) => tables.has(t));
  for (const table of scan) {
    for (const url of extractUploadUrls((await exec.query(`SELECT * FROM ${table}`)).recordset)) {
      if (candidates.has(url)) keptInUse.add(url);
    }
  }
  const toRemove = [...candidates].filter((url) => !keptInUse.has(url)).sort();

  await opts.finish(opts.execute ? 'commit' : 'rollback');
  const files = { found: candidates.size, keptInUse: keptInUse.size, removed: 0, failed: [] as { url: string; error: string }[] };
  if (opts.execute) {
    for (const url of toRemove) {
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one file at a time: a one-off purge must not flood Graph, and each failure is recorded
        await opts.removeFile(url);
        files.removed += 1;
      } catch (error) {
        files.failed.push({ url, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return { before: opts.before, jobs, committed: opts.execute, steps, files };
}
