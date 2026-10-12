// Read side for the My Approvals "Decided" tab: the approve / reject actions a
// user has taken, newest first. Read-only; the engine and projectors are
// untouched.
import { getReadPool, sql } from '@/lib/db';
import { userDisplayNameSql } from '@/server/userDisplaySql';

/** How many past decisions the tab shows. */
export const DECIDED_LIMIT = 100;

export interface DecidedItem {
  /** fc_workflow_actions.id — one row per decision. */
  actionId: number;
  instanceId: number;
  processId: number;
  objectType: string;
  objectId: string;
  /** Instance status now (approved / rejected / pending when later steps remain). */
  status: string;
  initiatedBy: number | null;
  initiatorName: string | null;
  createdAt: string | null;
  decision: 'APPROVE' | 'REJECT';
  comment: string | null;
  decidedAt: string | null;
}

function iso(value: unknown): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapRow(row: Record<string, unknown>): DecidedItem {
  return {
    actionId: Number(row.action_id),
    instanceId: Number(row.instance_id),
    processId: Number(row.process_id),
    objectType: String(row.object_type),
    objectId: String(row.object_id),
    status: String(row.status),
    initiatedBy: row.initiated_by == null ? null : Number(row.initiated_by),
    initiatorName: (row.initiator_name as string | null) ?? null,
    createdAt: iso(row.created_at),
    decision: row.decision === 'REJECT' ? 'REJECT' : 'APPROVE',
    comment: (row.comment as string | null) ?? null,
    decidedAt: iso(row.decided_at),
  };
}

export async function listDecidedByUser(userId: number): Promise<DecidedItem[]> {
  const pool = await getReadPool();
  const r = await pool
    .request()
    .input('userId', sql.Int, userId)
    .input('limit', sql.Int, DECIDED_LIMIT)
    .query(
      `SELECT TOP (@limit) a.id AS action_id, i.id AS instance_id, i.process_id, i.object_type, i.object_id,
              i.status, i.initiated_by, ${userDisplayNameSql('iu')} AS initiator_name, i.created_at,
              a.action AS decision, a.comment, a.created_at AS decided_at
       FROM fc_workflow_actions a
       JOIN fc_workflow_instances i ON i.id = a.instance_id
       LEFT JOIN users iu ON iu.id = i.initiated_by
       WHERE a.actor_user_id = @userId AND a.action IN ('APPROVE', 'REJECT')
       ORDER BY a.created_at DESC, a.id DESC`,
    );
  return (r.recordset as Array<Record<string, unknown>>).map(mapRow);
}
