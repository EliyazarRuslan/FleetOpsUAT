/**
 * Append-only job event log helper.
 *
 * Phases 2/3/5/6 of the platform redesign use fc_job_events as the
 * single source of truth for job state transitions. Producers should
 * call appendEvent() at every state change instead of (or alongside)
 * mutating row-level status fields.
 *
 * Read paths (e.g. SLA breach queries, job timelines, dashboards) join
 * fc_job_events to the parent tables for context.
 */

import { getPool, sql } from '@/lib/db';

export type JobType =
  | 'DETAILING'
  | 'BREAKDOWN'
  | 'RECOVERY'
  | 'WORKSHOP'
  | 'REPLACEMENT'
  | 'OTHER';

export type ActorRole =
  | 'DRIVER'
  | 'RECOVERY'
  | 'WORKSHOP'
  | 'WASH_VENDOR'
  | 'CCE'
  | 'SYSTEM'
  | 'CUSTOMER';

/**
 * Canonical event types. Producers are not strictly limited to this list
 * but consumers (SLA, dashboards) only react to known types.
 */
export type EventType =
  | 'CREATED'
  | 'ROUTED'
  | 'PICKED_UP'
  | 'ARRIVED_WORKSHOP'
  | 'DIAGNOSED'
  | 'QUOTE_PENDING'
  | 'QUOTE_APPROVED'
  | 'IN_REPAIR'
  | 'READY'
  | 'RETURNED'
  | 'COMPLETED'
  | 'VOUCHER_SENT'
  | 'INVOICE_DRAFTED'
  | 'INCENTIVE_POSTED'
  | 'SLA_BREACH'
  | 'CANCELLED'
  | string; // permissive — phases will mint new types

export interface JobEventInput {
  vehicleId?: string | null;
  vehicleNo?: string | null;
  jobType: JobType;
  jobRefTable?: string | null;
  jobRefId?: string | null;
  eventType: EventType;
  eventSummary?: string | null;
  payload?: unknown; // serialised to JSON
  actorUserId?: number | null;
  actorUserEmail?: string | null;
  actorRole?: ActorRole | null;
  geoLat?: number | null;
  geoLng?: number | null;
  photoIds?: string[] | null;
  occurredAt?: Date | null; // defaults to now
}

function newId(): string {
  // Compact, sortable, low-collision id without a fresh dependency.
  // 18 chars: 10-char timestamp (ms36) + 8-char random.
  const t = Date.now().toString(36).padStart(10, '0');
  const r = Math.random().toString(36).slice(2, 10).padStart(8, '0');
  return `evt_${t}${r}`;
}

/**
 * Append a single event. Best-effort: a logging failure must never
 * block the originating mutation — wrap calls in `.catch(console.error)`.
 */
export async function appendEvent(input: JobEventInput): Promise<string> {
  const id = newId();
  const pool = await getPool();
  await pool
    .request()
    .input('id', sql.VarChar(100), id)
    .input('vehicle_id', sql.VarChar(100), input.vehicleId ?? null)
    .input('vehicle_no', sql.NVarChar(50), input.vehicleNo ?? null)
    .input('job_type', sql.NVarChar(32), input.jobType)
    .input('job_ref_table', sql.NVarChar(64), input.jobRefTable ?? null)
    .input('job_ref_id', sql.NVarChar(100), input.jobRefId ?? null)
    .input('event_type', sql.NVarChar(64), input.eventType)
    .input('event_summary', sql.NVarChar(500), input.eventSummary ?? null)
    .input(
      'payload',
      sql.NVarChar(sql.MAX),
      input.payload != null ? JSON.stringify(input.payload) : null,
    )
    .input('actor_user_id', sql.Int, input.actorUserId ?? null)
    .input('actor_user_email', sql.NVarChar(200), input.actorUserEmail ?? null)
    .input('actor_role', sql.NVarChar(50), input.actorRole ?? null)
    .input('geo_lat', sql.Decimal(9, 6), input.geoLat ?? null)
    .input('geo_lng', sql.Decimal(9, 6), input.geoLng ?? null)
    .input(
      'photo_ids',
      sql.NVarChar(2000),
      input.photoIds && input.photoIds.length > 0 ? JSON.stringify(input.photoIds) : null,
    )
    .input('occurred_at', sql.DateTime2, input.occurredAt ?? new Date())
    .query(`
      INSERT INTO fc_job_events (
        id, vehicle_id, vehicle_no, job_type, job_ref_table, job_ref_id,
        event_type, event_summary, payload,
        actor_user_id, actor_user_email, actor_role,
        geo_lat, geo_lng, photo_ids, occurred_at
      ) VALUES (
        @id, @vehicle_id, @vehicle_no, @job_type, @job_ref_table, @job_ref_id,
        @event_type, @event_summary, @payload,
        @actor_user_id, @actor_user_email, @actor_role,
        @geo_lat, @geo_lng, @photo_ids, @occurred_at
      )
    `);
  return id;
}
