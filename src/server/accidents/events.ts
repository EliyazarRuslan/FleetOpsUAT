// fc_accident_events: the case timeline and audit trail (status changes,
// costs, reports, attachments, NRIC reveals, booking overrides). Written in
// the same transaction as the change it records.
import { getReadPool, sql } from '@/lib/db';
import type { AccidentEventKind } from '@/lib/accidents/vocabulary';
import { requireAccidentSchema, type Actor, type Exec } from './txn';

export interface EventInput {
  kind: AccidentEventKind;
  from?: string | null;
  to?: string | null;
  note?: string | null;
}

const clip = (v: string | null | undefined, max: number): string | null => (v == null ? null : v.slice(0, max));

export async function recordEvent(exec: Exec, caseId: string, event: EventInput, actor: Actor): Promise<void> {
  await exec()
    .input('case_id', sql.NVarChar(100), caseId)
    .input('kind', sql.VarChar(20), event.kind)
    .input('from_value', sql.NVarChar(200), clip(event.from, 200))
    .input('to_value', sql.NVarChar(200), clip(event.to, 200))
    .input('note', sql.NVarChar(1000), clip(event.note, 1000))
    .input('actor_user_id', sql.Int, actor.userId ?? null)
    .input('actor_mobile_user_id', sql.NVarChar(100), actor.mobileUserId ?? null)
    .query(`
      INSERT INTO fc_accident_events (case_id, kind, from_value, to_value, note, actor_user_id, actor_mobile_user_id)
      VALUES (@case_id, @kind, @from_value, @to_value, @note, @actor_user_id, @actor_mobile_user_id)`);
}

export interface AccidentEvent {
  id: number;
  kind: AccidentEventKind;
  from: string | null;
  to: string | null;
  note: string | null;
  actorUserId: number | null;
  actorMobileUserId: string | null;
  actorName: string | null;
  at: Date;
}

interface EventRow {
  id: number | string;
  kind: AccidentEventKind;
  from_value: string | null;
  to_value: string | null;
  note: string | null;
  actor_user_id: number | null;
  actor_mobile_user_id: string | null;
  actor_name: string | null;
  at: Date;
}

/** Case timeline, oldest first. */
export async function listEvents(caseId: string): Promise<AccidentEvent[]> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request()
    .input('case_id', sql.NVarChar(100), caseId)
    .query<EventRow>(`
      SELECT e.id, e.kind, e.from_value, e.to_value, e.note, e.actor_user_id, e.actor_mobile_user_id, e.at,
             COALESCE(NULLIF(u.full_name, ''), NULLIF(mu.full_name, ''), mu.email) AS actor_name
      FROM fc_accident_events e
      LEFT JOIN users u ON u.id = e.actor_user_id
      LEFT JOIN mobile_users mu ON mu.id = e.actor_mobile_user_id
      WHERE e.case_id = @case_id
      ORDER BY e.at, e.id`);
  return r.recordset.map((e) => ({
    id: Number(e.id),
    kind: e.kind,
    from: e.from_value,
    to: e.to_value,
    note: e.note,
    actorUserId: e.actor_user_id,
    actorMobileUserId: e.actor_mobile_user_id,
    actorName: e.actor_name,
    at: e.at,
  }));
}
