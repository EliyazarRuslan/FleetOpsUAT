// Accident case writes for incident cases (spec 2026-10-23 §3.1). Legacy rows
// (no incident_no / status) are never touched here: they keep running on the
// existing /api/accidents lifecycle. Callers enforce catalog permissions
// (accidents:set-status etc.); the store enforces state, schema presence and
// the audit trail.
import { sql } from '@/lib/db';
import { caseCreateSchema, statusChangeSchema, type CaseCreateInput, type StatusChangeInput } from '@/lib/accidents/schemas';
import {
  canTransition, isAccidentStatus, sectionForStatus, statusStamps, type AccidentStatus,
} from '@/lib/accidents/vocabulary';
import { AccidentError } from './errors';
import { recordEvent } from './events';
import { allocateIncidentNo } from './incidentNo';
import { sgWallSql, sgWallTime } from './sqlTime';
import { inAccidentTransaction, newId, requireAccidentSchema, type Actor, type Exec } from './txn';

const SGT_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** "22/10/2026 0815HRS" — the free-text style the register's date_of_accident uses. */
export function registerDateText(iso: string): string {
  const p = Object.fromEntries(SGT_PARTS.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}${p.minute}HRS`;
}

function parsed<T>(result: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } }): T {
  if (!result.success) throw new AccidentError('INVALID', result.error.issues[0]?.message ?? 'Invalid input');
  return result.data;
}

/** Insert a new incident case on the caller's transaction. */
export async function insertCase(exec: Exec, input: CaseCreateInput, actor: Actor): Promise<{ id: string; incidentNo: string }> {
  const incidentNo = await allocateIncidentNo(exec);
  const veh = await exec().input('vn', sql.VarChar(50), input.vehicleNo).query<{ id: string }>('SELECT id FROM vehicles WHERE vehicle_number = @vn');
  const id = newId();
  await exec()
    .input('id', sql.NVarChar(100), id)
    .input('vid', sql.NVarChar(100), veh.recordset[0]?.id ?? null)
    .input('veh', sql.NVarChar(50), input.vehicleNo)
    .input('section', sql.NVarChar(200), sectionForStatus('REPORTED', null))
    .input('incident_no', sql.NVarChar(20), incidentNo)
    .input('status', sql.NVarChar(20), 'REPORTED')
    .input('severity', sql.NVarChar(10), input.severity ?? null)
    .input('accident_at', sql.VarChar(30), input.accidentAt ? sgWallTime(new Date(input.accidentAt)) : null)
    .input('doa', sql.NVarChar(100), input.accidentAt ? registerDateText(input.accidentAt) : null)
    .input('agreement', sql.NVarChar(50), input.rentalAgreementNo || null)
    .input('driver', sql.NVarChar(200), input.driverName || null)
    .input('customer_id', sql.NVarChar(100), input.customerId || null)
    .input('descr', sql.NVarChar(2000), input.description || null)
    .input('remarks', sql.NVarChar(1000), 'Repair not done')
    .query(`
      INSERT INTO fc_accident_cases (
        id, vehicle_id, vehicle_number, section, incident_no, status, severity, accident_at, notified_at,
        date_of_accident, rental_agreement_no, driver_name, customer_id, description, remarks
      ) VALUES (
        @id, @vid, @veh, @section, @incident_no, @status, @severity, ${sgWallSql('accident_at')}, GETDATE(),
        @doa, @agreement, @driver, @customer_id, @descr, @remarks
      )`);
  await recordEvent(exec, id, { kind: 'STATUS', from: null, to: 'REPORTED', note: `Case opened ${incidentNo}` }, actor);
  return { id, incidentNo };
}

export async function createCase(input: CaseCreateInput, actor: Actor): Promise<{ id: string; incidentNo: string }> {
  const data = parsed(caseCreateSchema.safeParse(input));
  await requireAccidentSchema();
  return inAccidentTransaction((exec) => insertCase(exec, data, actor), 'createCase');
}

interface LockedCase {
  status: string | null;
  section: string | null;
  incident_no: string | null;
}

/** Read + lock a case row for the rest of the caller's transaction. */
export async function lockCase(exec: Exec, caseId: string): Promise<LockedCase> {
  const r = await exec().input('id', sql.NVarChar(100), caseId).query<LockedCase>(
    'SELECT status, section, incident_no FROM fc_accident_cases WITH (UPDLOCK, HOLDLOCK) WHERE id = @id',
  );
  const row = r.recordset[0];
  if (!row) throw new AccidentError('NOT_FOUND', 'Accident case not found');
  return row;
}

function transitionSql(from: AccidentStatus, to: AccidentStatus): string {
  const { set, clear } = statusStamps(from, to);
  return [
    'status = @status',
    'section = @section',
    ...set.map((c) => `${c} = COALESCE(${c}, GETDATE())`),
    ...clear.map((c) => `${c} = NULL`),
    'updated_at = GETDATE()',
  ].join(', ');
}

/** Move an incident case along the pipeline; writes the legacy section + a STATUS event atomically. */
export async function transitionStatus(
  caseId: string, change: StatusChangeInput, actor: Actor,
): Promise<{ status: AccidentStatus; section: string }> {
  const { to, note } = parsed(statusChangeSchema.safeParse(change));
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    const row = await lockCase(exec, caseId);
    if (!isAccidentStatus(row.status)) {
      throw new AccidentError('LEGACY_CASE', 'This case predates incident tracking — use the register actions');
    }
    const from = row.status;
    if (!canTransition(from, to)) throw new AccidentError('BAD_TRANSITION', `Cannot move a case from ${from} to ${to}`);
    const section = sectionForStatus(to, row.section);
    await exec()
      .input('id', sql.NVarChar(100), caseId)
      .input('status', sql.NVarChar(20), to)
      .input('section', sql.NVarChar(200), section)
      .query(`UPDATE fc_accident_cases SET ${transitionSql(from, to)} WHERE id = @id`);
    await recordEvent(exec, caseId, { kind: 'STATUS', from, to, note: note ?? null }, actor);
    return { status: to, section };
  }, 'transitionStatus');
}
