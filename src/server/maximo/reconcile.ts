// Hourly check (spec 2026-11-20 §4.5): lists everything about the Maximo sync that
// does not line up and e-mails only when that list changes. Never throws.
import { createHash } from 'node:crypto';
import { getReadPool, sql } from '@/lib/db';
import { HOLD_REASON, type HoldCode } from '@/lib/maximo/types';
import { ALERT_SUBJECT_PREFIX, sendMaximoAlert } from './alerts';
import { maximoAlertEmails, maximoSyncMode } from './config';
import { hasMaximoSyncSchema } from './schema';
import { loadMaximoSyncState, SYNC_SOURCE, writeMaximoSyncState } from './syncState';

export const PENDING_TRIES = 5;
export const SYNC_STALE_MIN = 15;
export const NOT_IN_MAXIMO_HOURS = 24;
export const READER_STALE_HOURS = 2;
export const THRASH_PER_DAY = 5;

export type FindingCode =
  | 'HELD' | 'FAILED' | 'PENDING_TOO_LONG' | 'NOT_IN_MAXIMO'
  | 'CANCELLED_IN_MAXIMO' | 'SYNC_STALE' | 'READER_STALE' | 'THRASHING';
export interface Finding { code: FindingCode; workshopJobId: string | null; plate: string | null; detail: string }

type Row = Record<string, unknown>;
type Pool = Awaited<ReturnType<typeof getReadPool>>;

const JOB_FROM = `
  FROM fc_maximo_work_orders mw
  LEFT JOIN workshop_jobs wj ON wj.id = mw.workshop_job_id COLLATE DATABASE_DEFAULT
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id`;
const JOB_COLS = 'mw.workshop_job_id, mw.sync_status, mw.hold_code, mw.last_error, mw.attempts, mw.wonum, v.vehicle_number';
const MAX_TEXT = 300;
/** Text that came from outside FleetOps is cut before it goes into an e-mail. */
const clip = (v: string): string => (v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v);
const text = (v: unknown): string | null => (v == null ? null : String(v));

async function run(pool: Pool, query: string, params: Record<string, number> = {}): Promise<Row[]> {
  const req = pool.request();
  for (const [name, value] of Object.entries(params)) req.input(name, sql.Int, value);
  return (await req.query<Row>(query)).recordset;
}

function jobFinding(code: FindingCode, r: Row, detail: string): Finding {
  return { code, workshopJobId: String(r.workshop_job_id), plate: text(r.vehicle_number), detail };
}

async function linkFindings(pool: Pool): Promise<Finding[]> {
  const out: Finding[] = [];
  const held = await run(pool, `SELECT ${JOB_COLS} ${JOB_FROM} WHERE mw.sync_status IN ('HELD', 'FAILED')`);
  for (const r of held) {
    if (r.sync_status === 'HELD') {
      const reason = HOLD_REASON[r.hold_code as HoldCode] ?? 'The job is on hold.';
      out.push(jobFinding('HELD', r, reason));
    } else {
      out.push(jobFinding('FAILED', r, clip(text(r.last_error) ?? 'The send failed.')));
    }
  }
  const pending = await run(pool,
    `SELECT ${JOB_COLS} ${JOB_FROM} WHERE mw.sync_status = 'PENDING' AND mw.attempts >= @tries`,
    { tries: PENDING_TRIES });
  for (const r of pending) out.push(jobFinding('PENDING_TOO_LONG', r, `Still waiting after ${Number(r.attempts)} tries.`));
  const unseen = await run(pool, `SELECT ${JOB_COLS} ${JOB_FROM}
    WHERE mw.wonum IS NOT NULL AND (mw.origin IS NULL OR mw.origin <> 'MOCK') AND mw.mx_seen_at IS NULL
      AND mw.pushed_at < DATEADD(HOUR, -@hours, GETDATE())`, { hours: NOT_IN_MAXIMO_HOURS });
  for (const r of unseen) {
    out.push(jobFinding('NOT_IN_MAXIMO', r, `Work order ${text(r.wonum)} was sent over ${NOT_IN_MAXIMO_HOURS} hours ago but Maximo has not shown it yet.`));
  }
  const cancelled = await run(pool, `SELECT ${JOB_COLS} ${JOB_FROM}
    WHERE mw.mx_status = 'CAN' AND wj.status NOT IN ('COMPLETED', 'CANCELLED')`);
  for (const r of cancelled) {
    out.push(jobFinding('CANCELLED_IN_MAXIMO', r, `Work order ${text(r.wonum)} is cancelled in Maximo but the job is still open.`));
  }
  return out;
}

async function thrashFindings(pool: Pool): Promise<Finding[]> {
  const rows = await run(pool, `
    SELECT l.workshop_job_id, COUNT(*) AS n, MAX(v.vehicle_number) AS vehicle_number
    FROM fc_maximo_sync_log l
    LEFT JOIN workshop_jobs wj ON wj.id = l.workshop_job_id COLLATE DATABASE_DEFAULT
    LEFT JOIN vehicles v ON v.id = wj.vehicle_id
    WHERE l.action = 'UPDATE' AND l.at >= DATEADD(HOUR, -24, GETDATE())
    GROUP BY l.workshop_job_id
    HAVING COUNT(*) > @limit`, { limit: THRASH_PER_DAY });
  return rows.map((r) => jobFinding('THRASHING', r, `Updated ${Number(r.n)} times in the last day.`));
}

async function stateFindings(pool: Pool, readerCounts: boolean): Promise<Finding[]> {
  const rows = await run(pool, `
    SELECT source, last_status,
      CASE WHEN last_synced_at IS NULL OR last_status <> 'OK'
             OR DATEDIFF(MINUTE, last_synced_at, GETDATE()) >
                CASE source WHEN '${SYNC_SOURCE.sync}' THEN @syncMin ELSE @readerMin END
           THEN 1 ELSE 0 END AS stale
    FROM fc_sync_state WHERE source IN ('${SYNC_SOURCE.sync}', '${SYNC_SOURCE.status}')`,
  { syncMin: SYNC_STALE_MIN, readerMin: READER_STALE_HOURS * 60 });
  const stale = (source: string): boolean => {
    const r = rows.find((x) => x.source === source);
    return !r || Number(r.stale) === 1;
  };
  const out: Finding[] = [];
  if (stale(SYNC_SOURCE.sync)) {
    out.push({ code: 'SYNC_STALE', workshopJobId: null, plate: null, detail: `The work-order sync has not run cleanly in the last ${SYNC_STALE_MIN} minutes.` });
  }
  if (readerCounts && stale(SYNC_SOURCE.status)) {
    out.push({ code: 'READER_STALE', workshopJobId: null, plate: null, detail: `The status read-back from Maximo has not run cleanly in the last ${READER_STALE_HOURS} hours.` });
  }
  return out;
}

export async function collectFindings(): Promise<Finding[]> {
  const pool = await getReadPool();
  return [
    ...(await linkFindings(pool)),
    ...(await thrashFindings(pool)),
    ...(await stateFindings(pool, maximoSyncMode() !== 'mock')),
  ];
}

export function findingsDigest(findings: readonly Finding[]): string {
  if (findings.length === 0) return '';
  const keys = findings.map((f) => `${f.code}|${f.workshopJobId ?? ''}`).sort();
  return createHash('sha256').update(keys.join('\n')).digest('hex').slice(0, 32);
}

function describe(f: Finding): string {
  const who = f.plate ? `Vehicle ${f.plate}` : f.workshopJobId ? `Workshop job ${f.workshopJobId}` : 'Maximo sync';
  return `- ${who}: ${f.detail}`;
}

function buildMail(findings: readonly Finding[]): { subject: string; lines: string[] } {
  if (findings.length === 0) {
    return { subject: `${ALERT_SUBJECT_PREFIX} all clear`, lines: ['All clear: nothing about the Maximo work-order sync needs attention now.'] };
  }
  return {
    subject: `${ALERT_SUBJECT_PREFIX} ${findings.length} item${findings.length === 1 ? '' : 's'} need attention`,
    lines: [
      'These items do not line up between FleetOps and Maximo:',
      ...findings.map(describe),
      'Held or failed jobs can be retried from Settings → Maximo Sync → Retry.',
    ],
  };
}

/** True when the change reached people, or nobody is configured to receive it. */
async function deliver(findings: readonly Finding[]): Promise<boolean> {
  if (maximoAlertEmails().length === 0) {
    console.log(`[maximo] hourly check found ${findings.length} item(s); no alert recipients configured`);
    return true;
  }
  const mail = buildMail(findings);
  return sendMaximoAlert(mail.subject, mail.lines);
}

export async function runMaximoReconcile(): Promise<{ skipped: 'off' | 'no-schema' | null; findings: number; emailed: boolean }> {
  if (maximoSyncMode() === 'off') return { skipped: 'off', findings: 0, emailed: false };
  let count = 0;
  let emailed = false;
  let marker: string | undefined;
  let failure: unknown = null;
  try {
    if (!(await hasMaximoSyncSchema(await getReadPool()))) return { skipped: 'no-schema', findings: 0, emailed: false };
    const stored = (await loadMaximoSyncState(SYNC_SOURCE.reconcile))?.lastMarker ?? '';
    const findings = await collectFindings();
    count = findings.length;
    const digest = findingsDigest(findings);
    marker = stored;
    if (digest !== stored) {
      const recipients = maximoAlertEmails().length > 0;
      const delivered = await deliver(findings);
      emailed = delivered && recipients;
      if (delivered) marker = digest;
    }
  } catch (e) {
    failure = e;
    marker = undefined;
    emailed = false;
    console.error('[maximo] hourly check failed:', e);
  }
  await writeMaximoSyncState(SYNC_SOURCE.reconcile, {
    status: failure ? 'ERROR' : 'OK',
    count,
    ...(marker === undefined ? {} : { marker }),
    message: failure ? (failure instanceof Error ? failure.message : String(failure)) : `${count} item(s) need attention`,
  });
  return { skipped: null, findings: count, emailed };
}
