// fc_preopen_events: the pre-open check's audit trail (creation, action and
// status changes, workshop / vehicle-status hand-offs, QC pass and fail,
// warn, override, consumption, lapse). Written in the same transaction as the
// change it records (mirrors accidents/events.ts). A plate-only event (no
// check yet, e.g. an override on a plate with no pre-open) has checkId null.
import { getReadPool, sql } from '@/lib/db';
import type { PreopenEventKind } from '@/lib/preopen/types';
import { normalizePlate } from '@/server/vehicleCondition/rows';
import { requirePreopenSchema, type Exec } from './txn';

export interface PreopenActor {
  userId?: number | null;
  mobileUserId?: string | null;
}

export interface PreopenEventInput {
  checkId: string | null;
  plate: string;
  kind: PreopenEventKind;
  from?: string | null;
  to?: string | null;
  note?: string | null;
}

const clip = (v: string | null | undefined, max: number): string | null => (v == null ? null : v.slice(0, max));

export async function recordPreopenEvent(exec: Exec, event: PreopenEventInput, actor: PreopenActor): Promise<void> {
  await exec()
    .input('check_id', sql.NVarChar(100), event.checkId)
    .input('vehicle_number', sql.NVarChar(50), normalizePlate(event.plate))
    .input('kind', sql.VarChar(20), event.kind)
    .input('from_value', sql.NVarChar(200), clip(event.from, 200))
    .input('to_value', sql.NVarChar(200), clip(event.to, 200))
    .input('note', sql.NVarChar(1000), clip(event.note, 1000))
    .input('actor_user_id', sql.Int, actor.userId ?? null)
    .input('actor_mobile_user_id', sql.NVarChar(100), actor.mobileUserId ?? null)
    .query(`
      INSERT INTO fc_preopen_events (check_id, vehicle_number, kind, from_value, to_value, note, actor_user_id, actor_mobile_user_id)
      VALUES (@check_id, @vehicle_number, @kind, @from_value, @to_value, @note, @actor_user_id, @actor_mobile_user_id)`);
}

export interface PreopenEvent {
  id: number;
  checkId: string | null;
  plate: string;
  kind: PreopenEventKind;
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
  check_id: string | null;
  vehicle_number: string;
  kind: PreopenEventKind;
  from_value: string | null;
  to_value: string | null;
  note: string | null;
  actor_user_id: number | null;
  actor_mobile_user_id: string | null;
  actor_name: string | null;
  at: Date;
}

/** A check's trail, oldest first. */
export async function listPreopenEvents(checkId: string): Promise<PreopenEvent[]> {
  await requirePreopenSchema();
  const pool = await getReadPool();
  const r = await pool.request()
    .input('check_id', sql.NVarChar(100), checkId)
    .query<EventRow>(`
      SELECT e.id, e.check_id, e.vehicle_number, e.kind, e.from_value, e.to_value, e.note,
             e.actor_user_id, e.actor_mobile_user_id, e.at,
             COALESCE(NULLIF(u.full_name, ''), NULLIF(mu.full_name, ''), mu.email) AS actor_name
      FROM fc_preopen_events e
      LEFT JOIN users u ON u.id = e.actor_user_id
      LEFT JOIN mobile_users mu ON mu.id = e.actor_mobile_user_id
      WHERE e.check_id = @check_id
      ORDER BY e.at, e.id`);
  return r.recordset.map((e) => ({
    id: Number(e.id),
    checkId: e.check_id,
    plate: e.vehicle_number,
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
