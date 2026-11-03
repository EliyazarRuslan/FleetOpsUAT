import { getReadPool, sql } from '@/lib/db';
import { isIsoDateString } from '@/lib/sgTime';

/** Bad export params — the export route answers 400. */
export class CommandCenterExportError extends Error {}

export interface CommandCenterExportFilters {
  /** Board date (yyyy-mm-dd); null keeps the legacy "latest 5,000 jobs, all dates" export. */
  date: string | null;
  /** Board PIC filter (substring match, as on the board). */
  pic: string;
  /** Board search (same fields the board searches). */
  q: string;
}

const MAX_FILTER_LEN = 100;

function cleanText(value: string | null): string {
  return (value ?? '').trim().slice(0, MAX_FILTER_LEN);
}

/** Optional `date`, `pic`, `q` params. An invalid date is rejected rather than ignored. */
export function parseCommandCenterExportFilters(params: URLSearchParams): CommandCenterExportFilters {
  const rawDate = (params.get('date') ?? '').trim();
  if (rawDate && !isIsoDateString(rawDate)) throw new CommandCenterExportError('date must be yyyy-mm-dd');
  return { date: rawDate || null, pic: cleanText(params.get('pic')), q: cleanText(params.get('q')) };
}

export interface ExportQuery {
  text: string;
  inputs: Array<{ name: string; value: string }>;
}

/**
 * SQL for the export. With a date it is the day's jobs — every job dated that
 * day except cancelled ones, the same count the board's day total and the
 * calendar show. PIC / search narrow it the way the board does.
 */
export function buildCommandCenterExportQuery({ date, pic, q }: CommandCenterExportFilters): ExportQuery {
  const conditions: string[] = [];
  const inputs: ExportQuery['inputs'] = [];
  if (date) {
    conditions.push('job_date = @date', "(status IS NULL OR status <> 'CANCELLED')");
    inputs.push({ name: 'date', value: date });
  }
  if (pic) {
    conditions.push('job_pic LIKE @pic');
    inputs.push({ name: 'pic', value: `%${pic}%` });
  }
  if (q) {
    conditions.push('(vehicle_number LIKE @q OR company LIKE @q OR job_scope LIKE @q OR username LIKE @q OR detail_id LIKE @q)');
    inputs.push({ name: 'q', value: `%${q}%` });
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  // A single day is small; the cap only matters for the legacy all-dates export.
  const text = `
    SELECT TOP 5000 job_date, vehicle_number, time_slot, status, job_pic,
           pick_up_by, job_scope
    FROM fc_detailing_jobs
    ${where}
    ORDER BY job_date DESC, slot_order`;
  return { text, inputs };
}

const str = (v: unknown): string => (v ? String(v) : '');

/** Command Center board = detailing jobs (fc_detailing_jobs). */
export async function exportCommandCenterJobs(filters: CommandCenterExportFilters): Promise<Record<string, unknown>[]> {
  const { text, inputs } = buildCommandCenterExportQuery(filters);
  const pool = await getReadPool();
  const request = inputs.reduce((req, { name, value }) => req.input(name, sql.VarChar(MAX_FILTER_LEN + 2), value), pool.request());
  const result = await request.query(text);
  return result.recordset.map((r: Record<string, unknown>) => ({
    'Job Date': str(r.job_date),
    'Vehicle': str(r.vehicle_number),
    'Time Slot': str(r.time_slot),
    'Status': str(r.status),
    'Job PIC': str(r.job_pic),
    'Pick Up By': str(r.pick_up_by),
    'Job Scope': str(r.job_scope),
  }));
}
