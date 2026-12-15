import { agreementColumnsReady } from '@/server/detailing/agreementColumns';
import { maximoDbState } from '@/lib/maximoDb';
import { getPool, getReadPool, sql } from '@/lib/db';
import type { AgreementLookup } from '@/lib/agreementStatus';
import { TERMINAL_STATUSES } from '@/lib/managementDashboard/identity';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { logActionAudit } from '@/server/audit';
import { lookupAgreementByPlate, lookupAgreementsByPlates, lookupAgreementStatuses } from '@/server/maximo/agreementLookup';
import { onJobAgreementChanged } from './agreementHooks';
import { agreementFields, type AgreementRow } from './agreementWrite';

// Keep the SQL timestamp at full precision for optimistic concurrency.
type Snapshot = AgreementRow & { checked_version: string | null; closed?: number };
type Actor = { userId: number; email: string; fullName?: string };
/** `fill: false` refreshes the status only. `actor` is the person who asked, when one did. */
type Options = { jobIds?: string[]; fresh?: boolean; fill?: boolean; actor?: Actor };
type Check = AgreementLookup | { kind: 'skipped' };
const syncActor: Actor = { userId: 0, email: 'system@fleetops.local', fullName: 'Maximo sync' };
// A person left the agreement blank on purpose. Only a person fills it again.
const keptBlank = (job: AgreementRow) => !job.agreement_no && job.agreement_source === 'MANUAL';
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

async function loadJobs(ids?: string[]) {
  if (ids && !ids.length) return [];
  const req = (await getReadPool()).request();
  const bind = (prefix: string, values: readonly string[]) => values.map((v, i) => {
    req.input(prefix + i, sql.VarChar(100), v);
    return '@' + prefix + i;
  }).join(',');
  const closed = `status IN (${bind('t', TERMINAL_STATUSES)})`;
  const scope = ids ? `id IN (${bind('k', ids)})` : `
    (status IS NULL OR NOT ${closed})
    AND job_date >= DATEADD(day, -30, CONVERT(date, GETDATE()))
    AND NULLIF(LTRIM(RTRIM(vehicle_number)), '') IS NOT NULL`;
  return (await req.query<Snapshot>(`
    SELECT ${ids ? '' : 'TOP (500)'} id, vehicle_number, agreement_no, agreement_source, agreement_status, agreement_checked_at,
      CONVERT(varchar(33), agreement_checked_at, 126) AS checked_version,
      CASE WHEN ${closed} THEN 1 ELSE 0 END AS closed
    FROM fc_detailing_jobs WHERE ${scope} ORDER BY agreement_checked_at, id`)).recordset;
}

async function matches(jobs: AgreementRow[], opts: Options) {
  const plates = jobs.filter(j => opts.jobIds || (!j.agreement_no && !keptBlank(j))).map(j => normalizeVehiclePlate(j.vehicle_number ?? ''));
  const numbers = jobs.flatMap(j => j.agreement_no ? [j.agreement_no] : []);
  const byPlate = async (): Promise<Map<string, AgreementLookup>> => {
    if (opts.jobIds && plates.length === 1) {
      return new Map([[plates[0], await lookupAgreementByPlate(plates[0], { fresh: opts.fresh })]]);
    }
    return plates.length ? lookupAgreementsByPlates(plates) : new Map();
  };
  try {
    const [p, n] = await Promise.all([
      byPlate(), numbers.length ? lookupAgreementStatuses(numbers) : new Map<string, string | null>(),
    ]);
    return (job: AgreementRow) => ({
      plate: p.get(normalizeVehiclePlate(job.vehicle_number ?? '')) ?? { kind: 'none' } as const,
      status: n.get(job.agreement_no?.toUpperCase() ?? '') ?? null,
    });
  } catch (error) {
    const reason = (error as { reason?: string })?.reason === 'unconfigured' ? 'unconfigured' : 'unreachable';
    return () => ({ plate: { kind: 'unavailable', reason } as AgreementLookup, status: null });
  }
}

async function persist(row: Snapshot, fill: string | null, status: string | null) {
  const req = (await getPool()).request();
  req.input('id', sql.VarChar(100), row.id);
  req.input('plate', sql.NVarChar(50), row.vehicle_number);
  req.input('oldNo', sql.NVarChar(50), row.agreement_no);
  req.input('oldSource', sql.VarChar(16), row.agreement_source);
  req.input('oldStatus', sql.VarChar(24), row.agreement_status);
  req.input('no', sql.NVarChar(50), fill);
  req.input('status', sql.VarChar(24), status);
  // A newer manual edit or refresh wins, including a check with unchanged status.
  req.input('checked', sql.VarChar(33), row.checked_version);
  const result = await req.query<{ agreement_checked_at: Date }>(`
    DECLARE @saved TABLE (agreement_checked_at datetime2);
    UPDATE fc_detailing_jobs SET agreement_checked_at = GETDATE()
      ${fill ? ", agreement_no = @no, agreement_source = 'MAXIMO'" : ''}
      ${status !== row.agreement_status ? ', agreement_status = @status' : ''}
    OUTPUT inserted.agreement_checked_at INTO @saved
    WHERE id = @id AND ISNULL(vehicle_number,'') = ISNULL(@plate,'')
      AND ISNULL(agreement_no,'') = ISNULL(@oldNo,'')
      AND ISNULL(agreement_source,'') = ISNULL(@oldSource,'')
      AND ISNULL(agreement_status,'') = ISNULL(@oldStatus,'')
      AND ISNULL(CONVERT(varchar(33), agreement_checked_at, 126),'') = ISNULL(@checked,'');
    SELECT agreement_checked_at FROM @saved;`);
  return result.recordset[0]?.agreement_checked_at;
}

async function audit(row: AgreementRow, fill: string | null, status: string | null, actor: Actor) {
  const base = { action: 'UPDATE', module: 'detailing', recordTable: 'fc_detailing_jobs', recordId: row.id } as const;
  try {
    if (fill) {
      await logActionAudit(actor, { ...base, fieldName: 'agreementNo', newValue: fill, summary: 'Agreement filled from Maximo' });
    }
    if (status !== row.agreement_status) {
      await logActionAudit(actor, { ...base, fieldName: 'agreementStatus', oldValue: row.agreement_status ?? '',
        newValue: status ?? '', summary: 'Agreement status refreshed from Maximo' });
    }
  } catch (error) {
    // The job is already saved. Vouchers and open tabs must still hear about it.
    console.error('[agreement-refresh] audit failed:', row.id, message(error));
  }
  if (fill) await onJobAgreementChanged(row.id, row.agreement_no, fill);
}

function result(row: AgreementRow, maximo: Check) {
  return { id: row.id, ...agreementFields({ ...row }), maximo };
}

export async function refreshJobAgreements(opts: Options = {}) {
  if (!await agreementColumnsReady()) {
    return { scanned: 0, filled: 0, statusChanged: 0, unavailable: 0, failed: 0, jobs: opts.jobIds ? [] : undefined };
  }
  const rows = await loadJobs(opts.jobIds);
  // A finished job keeps the agreement it had. Its plate may be with the next customer by now.
  const due = rows.filter(r => !r.closed && (!opts.jobIds || opts.fresh || !r.agreement_checked_at ||
    Date.now() - r.agreement_checked_at.getTime() >= 120000));
  const dueRows = new Set(due);
  const jobs = opts.jobIds ? rows.filter(r => !dueRows.has(r)).map(r => result(r, { kind: 'skipped' })) : [];
  let filled = 0, statusChanged = 0, unavailable = 0, failed = 0;
  if (due.length) {
    const lookup = await matches(due, opts);
    for (const row of due) try {
      const { plate, status: stored } = lookup(row);
      if (plate.kind === 'unavailable') {
        unavailable++;
        if (opts.jobIds) jobs.push(result(row, plate));
        continue;
      }
      const mayFill = opts.fill !== false && !row.agreement_no && !keptBlank(row);
      const live = mayFill && plate.kind === 'found' && plate.live ? plate : null;
      const fill = live?.agreementNo ?? null;
      const status = row.agreement_no ? stored : live ? live.status : row.agreement_status;
      const checked = await persist(row, fill, status);
      if (!checked) {
        if (opts.jobIds) {
          const [current] = await loadJobs([row.id]);
          if (current) jobs.push(result(current, { kind: 'skipped' }));
        }
        continue;
      }
      if (fill) filled++;
      if (!fill && status !== row.agreement_status) statusChanged++;
      await audit(row, fill, status, opts.actor ?? syncActor);
      if (opts.jobIds) jobs.push(result({
        ...row, agreement_no: fill ?? row.agreement_no, agreement_status: status,
        agreement_source: fill ? 'MAXIMO' : row.agreement_source, agreement_checked_at: checked,
      }, plate));
    } catch (error) {
      // One bad row must not stop the rest of the run. A person asking about one job gets the error.
      if (opts.jobIds) throw error;
      failed++;
      console.error('[agreement-refresh] job failed:', row.id, message(error));
    }
  }
  return { scanned: rows.length, filled, statusChanged, unavailable, failed, jobs: opts.jobIds ? jobs : undefined };
}

export async function runAgreementRefresh() {
  if (maximoDbState().kind !== 'ready') {
    console.log('[agreement-refresh] Maximo not configured, skipping');
    return;
  }
  if (!await agreementColumnsReady()) {
    console.log('[agreement-refresh] agreement columns missing, skipping');
    return;
  }
  const { scanned, filled, statusChanged, unavailable, failed } = await refreshJobAgreements({});
  console.log('[agreement-refresh]', { scanned, filled, statusChanged, unavailable, failed });
}
