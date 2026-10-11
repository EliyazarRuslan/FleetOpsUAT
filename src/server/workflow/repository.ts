/**
 * Raw SQL data access for the workflow engine.
 *
 * All access goes through parameterized queries on the write pool (the engine
 * mutates state). Rows are mapped to camelCase via the helpers below. Functions
 * that participate in an atomic transition accept an optional `sql.Request`
 * bound to a transaction so locking (UPDLOCK) and projector side-effects share
 * one unit of work.
 */
import { getPool, sql } from '@/lib/db';
import { userDisplayNameSql } from '@/server/userDisplaySql';
import type {
  AssigneeType,
  WorkflowActionRecord,
  WorkflowActionType,
  WorkflowDelegate,
  WorkflowGroup,
  WorkflowInstance,
  WorkflowObjectType,
  WorkflowProcess,
  WorkflowStatus,
  WorkflowStep,
  WorkflowStepType,
} from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

function isoOrNull(value: any): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

function dateOrNull(value: any): string | null {
  return value instanceof Date ? value.toISOString().slice(0, 10) : null;
}

function mapProcess(row: any): WorkflowProcess {
  return {
    id: row.id,
    processKey: row.process_key,
    name: row.name,
    description: row.description ?? null,
    objectType: row.object_type as WorkflowObjectType,
    revision: row.revision,
    enabled: !!row.enabled,
    active: !!row.active,
    createdAt: isoOrNull(row.created_at),
    updatedAt: isoOrNull(row.updated_at),
  };
}

function mapStep(row: any): WorkflowStep {
  return {
    id: row.id,
    processId: row.process_id,
    stepKey: row.step_key,
    name: row.name,
    sequence: row.sequence,
    stepType: row.step_type as WorkflowStepType,
    requiresApproval: !!row.requires_approval,
    assigneeType: (row.assignee_type ?? null) as AssigneeType | null,
    assigneeRef: row.assignee_ref ?? null,
    onApproveStepKey: row.on_approve_step_key ?? null,
    onRejectStepKey: row.on_reject_step_key ?? null,
    terminalStatus: (row.terminal_status ?? null) as WorkflowStatus | null,
    createdAt: isoOrNull(row.created_at),
    updatedAt: isoOrNull(row.updated_at),
    slaMinutes: row.sla_minutes ?? null,
    escalateToType: (row.escalate_to_type ?? null) as AssigneeType | null,
    escalateToRef: row.escalate_to_ref ?? null,
  };
}

function mapInstance(row: any): WorkflowInstance {
  return {
    id: row.id,
    processId: row.process_id,
    objectType: row.object_type as WorkflowObjectType,
    objectId: row.object_id,
    currentStepKey: row.current_step_key ?? null,
    status: row.status as WorkflowStatus,
    assignedUserId: row.assigned_user_id ?? null,
    initiatedBy: row.initiated_by,
    createdAt: isoOrNull(row.created_at),
    completedAt: isoOrNull(row.completed_at),
    dueAt: isoOrNull(row.due_at),
    escalatedAt: isoOrNull(row.escalated_at),
  };
}

function mapAction(row: any): WorkflowActionRecord {
  return {
    id: row.id,
    instanceId: row.instance_id,
    fromStepKey: row.from_step_key ?? null,
    toStepKey: row.to_step_key ?? null,
    action: row.action as WorkflowActionType,
    actorUserId: row.actor_user_id ?? null,
    actorName: row.actor_name ?? null,
    comment: row.comment ?? null,
    createdAt: isoOrNull(row.created_at),
  };
}

function mapGroup(row: any): WorkflowGroup {
  return {
    id: row.id,
    groupKey: row.group_key,
    name: row.name,
    createdAt: isoOrNull(row.created_at),
  };
}

function mapDelegate(row: any): WorkflowDelegate {
  return {
    id: row.id,
    userId: row.user_id,
    delegateUserId: row.delegate_user_id,
    fromDate: dateOrNull(row.from_date),
    toDate: dateOrNull(row.to_date),
    active: !!row.active,
    createdAt: isoOrNull(row.created_at),
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

const PROCESS_COLUMNS = `
  id, process_key, name, description, object_type, revision, enabled, active,
  created_at, updated_at
`;
const STEP_COLUMNS = `
  id, process_id, step_key, name, sequence, step_type, requires_approval,
  assignee_type, assignee_ref, on_approve_step_key, on_reject_step_key,
  terminal_status, sla_minutes, escalate_to_type, escalate_to_ref,
  created_at, updated_at
`;
const INSTANCE_COLUMNS = `
  id, process_id, object_type, object_id, current_step_key, status,
  assigned_user_id, initiated_by, due_at, escalated_at, created_at, completed_at
`;

// ── processes ───────────────────────────────────────────────────────────────

/** The single active+enabled process for an object type, or null. */
export async function getActiveProcessByObject(
  objectType: WorkflowObjectType,
): Promise<WorkflowProcess | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('objectType', sql.VarChar(40), objectType)
    .query(
      `SELECT TOP 1 ${PROCESS_COLUMNS} FROM fc_workflow_processes
       WHERE object_type = @objectType AND active = 1 AND enabled = 1
       ORDER BY revision DESC`,
    );
  return r.recordset.length ? mapProcess(r.recordset[0]) : null;
}

export async function getProcessById(id: number): Promise<WorkflowProcess | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`SELECT ${PROCESS_COLUMNS} FROM fc_workflow_processes WHERE id = @id`);
  return r.recordset.length ? mapProcess(r.recordset[0]) : null;
}

export async function getProcessByKey(
  processKey: string,
): Promise<WorkflowProcess | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('key', sql.VarChar(40), processKey)
    .query(
      `SELECT TOP 1 ${PROCESS_COLUMNS} FROM fc_workflow_processes
       WHERE process_key = @key AND enabled = 1
       ORDER BY active DESC, revision DESC`,
    );
  return r.recordset.length ? mapProcess(r.recordset[0]) : null;
}

export async function listProcesses(): Promise<WorkflowProcess[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .query(
      `SELECT ${PROCESS_COLUMNS} FROM fc_workflow_processes
       ORDER BY object_type ASC, revision DESC`,
    );
  return r.recordset.map(mapProcess);
}

export interface NewProcess {
  processKey: string;
  name: string;
  description: string | null;
  objectType: WorkflowObjectType;
  revision?: number;
  enabled?: boolean;
  active?: boolean;
}

export async function createProcess(data: NewProcess): Promise<WorkflowProcess> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('key', sql.VarChar(40), data.processKey)
    .input('name', sql.NVarChar(120), data.name)
    .input('description', sql.NVarChar(500), data.description)
    .input('objectType', sql.VarChar(40), data.objectType)
    .input('revision', sql.Int, data.revision ?? 1)
    .input('enabled', sql.Bit, data.enabled ?? true)
    .input('active', sql.Bit, data.active ?? true)
    .query(
      `INSERT INTO fc_workflow_processes
         (process_key, name, description, object_type, revision, enabled, active, created_at, updated_at)
       OUTPUT INSERTED.*
       VALUES (@key, @name, @description, @objectType, @revision, @enabled, @active, SYSDATETIME(), SYSDATETIME())`,
    );
  return mapProcess(r.recordset[0]);
}

export interface ProcessUpdate {
  name?: string;
  description?: string | null;
  enabled?: boolean;
  active?: boolean;
}

export async function updateProcess(
  id: number,
  data: ProcessUpdate,
): Promise<WorkflowProcess | null> {
  const sets: string[] = [];
  const pool = await getPool();
  const req = pool.request().input('id', sql.Int, id);
  if (data.name !== undefined) {
    sets.push('name = @name');
    req.input('name', sql.NVarChar(120), data.name);
  }
  if (data.description !== undefined) {
    sets.push('description = @description');
    req.input('description', sql.NVarChar(500), data.description);
  }
  if (data.enabled !== undefined) {
    sets.push('enabled = @enabled');
    req.input('enabled', sql.Bit, data.enabled);
  }
  if (data.active !== undefined) {
    sets.push('active = @active');
    req.input('active', sql.Bit, data.active);
  }
  if (sets.length === 0) return getProcessById(id);
  sets.push('updated_at = SYSDATETIME()');
  const r = await req.query(
    `UPDATE fc_workflow_processes SET ${sets.join(', ')}
     OUTPUT INSERTED.* WHERE id = @id`,
  );
  return r.recordset.length ? mapProcess(r.recordset[0]) : null;
}

// ── steps ─────────────────────────────────────────────────────────────────

export async function getStep(
  processId: number,
  stepKey: string,
): Promise<WorkflowStep | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('processId', sql.Int, processId)
    .input('stepKey', sql.VarChar(40), stepKey)
    .query(
      `SELECT ${STEP_COLUMNS} FROM fc_workflow_steps
       WHERE process_id = @processId AND step_key = @stepKey`,
    );
  return r.recordset.length ? mapStep(r.recordset[0]) : null;
}

export async function listSteps(processId: number): Promise<WorkflowStep[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('processId', sql.Int, processId)
    .query(
      `SELECT ${STEP_COLUMNS} FROM fc_workflow_steps
       WHERE process_id = @processId ORDER BY sequence ASC, id ASC`,
    );
  return r.recordset.map(mapStep);
}

export interface NewStep {
  processId: number;
  stepKey: string;
  name: string;
  sequence: number;
  stepType?: WorkflowStepType;
  requiresApproval?: boolean;
  assigneeType?: AssigneeType | null;
  assigneeRef?: string | null;
  onApproveStepKey?: string | null;
  onRejectStepKey?: string | null;
  terminalStatus?: WorkflowStatus | null;
  slaMinutes?: number | null;
  escalateToType?: AssigneeType | null;
  escalateToRef?: string | null;
}

export async function createStep(data: NewStep): Promise<WorkflowStep> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('processId', sql.Int, data.processId)
    .input('stepKey', sql.VarChar(40), data.stepKey)
    .input('name', sql.NVarChar(120), data.name)
    .input('sequence', sql.Int, data.sequence)
    .input('stepType', sql.VarChar(20), data.stepType ?? 'APPROVAL')
    .input('requiresApproval', sql.Bit, data.requiresApproval ?? true)
    .input('assigneeType', sql.VarChar(10), data.assigneeType ?? null)
    .input('assigneeRef', sql.NVarChar(100), data.assigneeRef ?? null)
    .input('onApprove', sql.VarChar(40), data.onApproveStepKey ?? null)
    .input('onReject', sql.VarChar(40), data.onRejectStepKey ?? null)
    .input('terminalStatus', sql.VarChar(20), data.terminalStatus ?? null)
    .input('slaMinutes', sql.Int, data.slaMinutes ?? null)
    .input('escalateToType', sql.VarChar(10), data.escalateToType ?? null)
    .input('escalateToRef', sql.NVarChar(100), data.escalateToRef ?? null)
    .query(
      `INSERT INTO fc_workflow_steps
         (process_id, step_key, name, sequence, step_type, requires_approval,
          assignee_type, assignee_ref, on_approve_step_key, on_reject_step_key,
          terminal_status, sla_minutes, escalate_to_type, escalate_to_ref,
          created_at, updated_at)
       OUTPUT INSERTED.*
       VALUES (@processId, @stepKey, @name, @sequence, @stepType, @requiresApproval,
               @assigneeType, @assigneeRef, @onApprove, @onReject,
               @terminalStatus, @slaMinutes, @escalateToType, @escalateToRef,
               SYSDATETIME(), SYSDATETIME())`,
    );
  return mapStep(r.recordset[0]);
}

export interface StepUpdate {
  name?: string;
  sequence?: number;
  stepType?: WorkflowStepType;
  requiresApproval?: boolean;
  assigneeType?: AssigneeType | null;
  assigneeRef?: string | null;
  onApproveStepKey?: string | null;
  onRejectStepKey?: string | null;
  terminalStatus?: WorkflowStatus | null;
  slaMinutes?: number | null;
  escalateToType?: AssigneeType | null;
  escalateToRef?: string | null;
}

export async function updateStep(
  id: number,
  data: StepUpdate,
): Promise<WorkflowStep | null> {
  const sets: string[] = [];
  const pool = await getPool();
  const req = pool.request().input('id', sql.Int, id);
  if (data.name !== undefined) {
    sets.push('name = @name');
    req.input('name', sql.NVarChar(120), data.name);
  }
  if (data.sequence !== undefined) {
    sets.push('sequence = @sequence');
    req.input('sequence', sql.Int, data.sequence);
  }
  if (data.stepType !== undefined) {
    sets.push('step_type = @stepType');
    req.input('stepType', sql.VarChar(20), data.stepType);
  }
  if (data.requiresApproval !== undefined) {
    sets.push('requires_approval = @requiresApproval');
    req.input('requiresApproval', sql.Bit, data.requiresApproval);
  }
  if (data.assigneeType !== undefined) {
    sets.push('assignee_type = @assigneeType');
    req.input('assigneeType', sql.VarChar(10), data.assigneeType);
  }
  if (data.assigneeRef !== undefined) {
    sets.push('assignee_ref = @assigneeRef');
    req.input('assigneeRef', sql.NVarChar(100), data.assigneeRef);
  }
  if (data.onApproveStepKey !== undefined) {
    sets.push('on_approve_step_key = @onApprove');
    req.input('onApprove', sql.VarChar(40), data.onApproveStepKey);
  }
  if (data.onRejectStepKey !== undefined) {
    sets.push('on_reject_step_key = @onReject');
    req.input('onReject', sql.VarChar(40), data.onRejectStepKey);
  }
  if (data.terminalStatus !== undefined) {
    sets.push('terminal_status = @terminalStatus');
    req.input('terminalStatus', sql.VarChar(20), data.terminalStatus);
  }
  if (data.slaMinutes !== undefined) {
    sets.push('sla_minutes = @slaMinutes');
    req.input('slaMinutes', sql.Int, data.slaMinutes);
  }
  if (data.escalateToType !== undefined) {
    sets.push('escalate_to_type = @escalateToType');
    req.input('escalateToType', sql.VarChar(10), data.escalateToType);
  }
  if (data.escalateToRef !== undefined) {
    sets.push('escalate_to_ref = @escalateToRef');
    req.input('escalateToRef', sql.NVarChar(100), data.escalateToRef);
  }
  if (sets.length === 0) {
    const r = await req.query(`SELECT ${STEP_COLUMNS} FROM fc_workflow_steps WHERE id = @id`);
    return r.recordset.length ? mapStep(r.recordset[0]) : null;
  }
  sets.push('updated_at = SYSDATETIME()');
  const r = await req.query(
    `UPDATE fc_workflow_steps SET ${sets.join(', ')} OUTPUT INSERTED.* WHERE id = @id`,
  );
  return r.recordset.length ? mapStep(r.recordset[0]) : null;
}

export async function deleteStep(id: number): Promise<boolean> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`DELETE FROM fc_workflow_steps WHERE id = @id`);
  return r.rowsAffected[0] > 0;
}

// ── instances ───────────────────────────────────────────────────────────────

/**
 * The open (status='pending') instance for an object, or null.
 * Pass `request` (bound to a transaction) with `lock = true` to take an
 * UPDLOCK for an atomic transition.
 */
export async function getOpenInstanceForObject(
  objectType: WorkflowObjectType,
  objectId: string,
  request?: sql.Request,
  lock = false,
): Promise<WorkflowInstance | null> {
  const req = request ?? (await getPool()).request();
  const hint = lock ? 'WITH (UPDLOCK, ROWLOCK)' : '';
  const r = await req
    .input('objectType', sql.VarChar(40), objectType)
    .input('objectId', sql.NVarChar(100), objectId)
    .query(
      `SELECT TOP 1 ${INSTANCE_COLUMNS} FROM fc_workflow_instances ${hint}
       WHERE object_type = @objectType AND object_id = @objectId AND status = 'pending'`,
    );
  return r.recordset.length ? mapInstance(r.recordset[0]) : null;
}

export async function getInstanceById(
  id: number,
  request?: sql.Request,
  lock = false,
): Promise<WorkflowInstance | null> {
  const req = request ?? (await getPool()).request();
  const hint = lock ? 'WITH (UPDLOCK, ROWLOCK)' : '';
  const r = await req
    .input('id', sql.Int, id)
    .query(`SELECT ${INSTANCE_COLUMNS} FROM fc_workflow_instances ${hint} WHERE id = @id`);
  return r.recordset.length ? mapInstance(r.recordset[0]) : null;
}

export interface NewInstance {
  processId: number;
  objectType: WorkflowObjectType;
  objectId: string;
  currentStepKey: string | null;
  assignedUserId: number | null;
  initiatedBy: number;
  /** SLA window in minutes for the initial step; due_at = now + slaMinutes. */
  slaMinutes?: number | null;
}

export async function insertInstance(
  data: NewInstance,
  request?: sql.Request,
): Promise<WorkflowInstance> {
  const req = request ?? (await getPool()).request();
  const r = await req
    .input('processId', sql.Int, data.processId)
    .input('objectType', sql.VarChar(40), data.objectType)
    .input('objectId', sql.NVarChar(100), data.objectId)
    .input('currentStepKey', sql.VarChar(40), data.currentStepKey)
    .input('assignedUserId', sql.Int, data.assignedUserId)
    .input('initiatedBy', sql.Int, data.initiatedBy)
    .input('slaMinutes', sql.Int, data.slaMinutes ?? null)
    .query(
      `INSERT INTO fc_workflow_instances
         (process_id, object_type, object_id, current_step_key, status,
          assigned_user_id, initiated_by, due_at, created_at)
       OUTPUT INSERTED.*
       VALUES (@processId, @objectType, @objectId, @currentStepKey, 'pending',
               @assignedUserId, @initiatedBy,
               CASE WHEN @slaMinutes IS NULL THEN NULL ELSE DATEADD(MINUTE, @slaMinutes, SYSDATETIME()) END,
               SYSDATETIME())`,
    );
  return mapInstance(r.recordset[0]);
}

/**
 * Advance the current step. Also (re)computes due_at from the new step's SLA
 * and resets escalated_at so a fresh SLA window starts clean. Defaulting
 * `slaMinutes` to null keeps existing callers behaving safely (due_at is set
 * to NULL and escalated_at reset is harmless when the step has no SLA).
 */
export async function updateInstanceStep(
  id: number,
  currentStepKey: string | null,
  request: sql.Request,
  slaMinutes: number | null = null,
): Promise<void> {
  await request
    .input('id', sql.Int, id)
    .input('currentStepKey', sql.VarChar(40), currentStepKey)
    .input('slaMinutes', sql.Int, slaMinutes)
    .query(
      `UPDATE fc_workflow_instances
       SET current_step_key = @currentStepKey,
           due_at = CASE WHEN @slaMinutes IS NULL THEN NULL ELSE DATEADD(MINUTE, @slaMinutes, SYSDATETIME()) END,
           escalated_at = NULL
       WHERE id = @id`,
    );
}

export async function updateInstanceStatus(
  id: number,
  status: WorkflowStatus,
  request: sql.Request,
): Promise<void> {
  const completed = status !== 'pending';
  await request
    .input('id', sql.Int, id)
    .input('status', sql.VarChar(20), status)
    .query(
      `UPDATE fc_workflow_instances
       SET status = @status,
           current_step_key = ${completed ? 'NULL' : 'current_step_key'},
           completed_at = ${completed ? 'SYSDATETIME()' : 'NULL'}
       WHERE id = @id`,
    );
}

export async function updateInstanceAssignee(
  id: number,
  assignedUserId: number | null,
  request?: sql.Request,
): Promise<void> {
  const req = request ?? (await getPool()).request();
  await req
    .input('id', sql.Int, id)
    .input('assignedUserId', sql.Int, assignedUserId)
    .query(`UPDATE fc_workflow_instances SET assigned_user_id = @assignedUserId WHERE id = @id`);
}

/** Stamp escalated_at = now, so the sweep's `escalated_at IS NULL` guard prevents re-escalation. */
export async function updateInstanceEscalatedAt(
  id: number,
  request?: sql.Request,
): Promise<void> {
  const req = request ?? (await getPool()).request();
  await req
    .input('id', sql.Int, id)
    .query(`UPDATE fc_workflow_instances SET escalated_at = SYSDATETIME() WHERE id = @id`);
}

/** Open instances whose SLA has lapsed and have not yet been escalated. */
export async function listEscalationCandidates(): Promise<Array<{ id: number }>> {
  const pool = await getPool();
  const r = await pool.request().query(
    `SELECT id FROM fc_workflow_instances
     WHERE status = 'pending' AND due_at IS NOT NULL
       AND due_at < SYSDATETIME() AND escalated_at IS NULL`,
  );
  return r.recordset.map((row) => ({ id: row.id as number }));
}

// ── actions ─────────────────────────────────────────────────────────────────

export interface NewAction {
  instanceId: number;
  fromStepKey: string | null;
  toStepKey: string | null;
  action: WorkflowActionType;
  /** ESCALATE rows are system actions inserted with a NULL actor (D-02). */
  actorUserId: number | null;
  comment: string | null;
}

export async function insertAction(
  data: NewAction,
  request?: sql.Request,
): Promise<void> {
  const req = request ?? (await getPool()).request();
  await req
    .input('instanceId', sql.Int, data.instanceId)
    .input('fromStepKey', sql.VarChar(40), data.fromStepKey)
    .input('toStepKey', sql.VarChar(40), data.toStepKey)
    .input('action', sql.VarChar(20), data.action)
    .input('actorUserId', sql.Int, data.actorUserId)
    .input('comment', sql.NVarChar(1000), data.comment)
    .query(
      `INSERT INTO fc_workflow_actions
         (instance_id, from_step_key, to_step_key, action, actor_user_id, comment, created_at)
       VALUES (@instanceId, @fromStepKey, @toStepKey, @action, @actorUserId, @comment, SYSDATETIME())`,
    );
}

/** Action history for an instance (oldest first), with actor display name. */
export async function listActionsByInstance(
  instanceId: number,
): Promise<WorkflowActionRecord[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('instanceId', sql.Int, instanceId)
    .query(
      `SELECT a.id, a.instance_id, a.from_step_key, a.to_step_key, a.action,
              a.actor_user_id, ${userDisplayNameSql('u')} AS actor_name, a.comment, a.created_at
       FROM fc_workflow_actions a
       LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE a.instance_id = @instanceId
       ORDER BY a.created_at ASC, a.id ASC`,
    );
  return r.recordset.map(mapAction);
}

// ── groups ──────────────────────────────────────────────────────────────────

export async function listGroups(): Promise<WorkflowGroup[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .query(`SELECT id, group_key, name, created_at FROM fc_workflow_groups ORDER BY name ASC`);
  return r.recordset.map(mapGroup);
}

export async function getGroupByKey(groupKey: string): Promise<WorkflowGroup | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('key', sql.VarChar(40), groupKey)
    .query(`SELECT id, group_key, name, created_at FROM fc_workflow_groups WHERE group_key = @key`);
  return r.recordset.length ? mapGroup(r.recordset[0]) : null;
}

export async function getGroupById(id: number): Promise<WorkflowGroup | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('id', sql.Int, id)
    .query(`SELECT id, group_key, name, created_at FROM fc_workflow_groups WHERE id = @id`);
  return r.recordset.length ? mapGroup(r.recordset[0]) : null;
}

/** All groups with the count of members in each (for the admin list). */
export async function listGroupsWithCounts(): Promise<
  Array<WorkflowGroup & { memberCount: number }>
> {
  const pool = await getPool();
  const r = await pool
    .request()
    .query(
      `SELECT g.id, g.group_key, g.name, g.created_at,
              COUNT(m.user_id) AS member_count
       FROM fc_workflow_groups g
       LEFT JOIN fc_workflow_group_members m ON m.group_id = g.id
       GROUP BY g.id, g.group_key, g.name, g.created_at
       ORDER BY g.name ASC`,
    );
  return r.recordset.map((row) => ({
    ...mapGroup(row),
    memberCount: Number(row.member_count) || 0,
  }));
}

/** Members of a group (by group id), with user display name + email. */
export async function listGroupMembers(
  groupId: number,
): Promise<Array<{ userId: number; name: string; email: string }>> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('groupId', sql.Int, groupId)
    .query(
      `SELECT m.user_id,
              COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)), ''), u.email) AS name,
              u.email
       FROM fc_workflow_group_members m
       INNER JOIN users u ON u.id = m.user_id
       WHERE m.group_id = @groupId
       ORDER BY name ASC`,
    );
  return r.recordset.map((row) => ({
    userId: row.user_id as number,
    name: row.name as string,
    email: row.email as string,
  }));
}

/** User IDs belonging to a group identified by group_key. */
export async function listGroupMemberIds(groupKey: string): Promise<number[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('key', sql.VarChar(40), groupKey)
    .query(
      `SELECT m.user_id FROM fc_workflow_group_members m
       INNER JOIN fc_workflow_groups g ON g.id = m.group_id
       WHERE g.group_key = @key`,
    );
  return r.recordset.map((row) => row.user_id as number);
}

export async function addGroupMember(groupId: number, userId: number): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('groupId', sql.Int, groupId)
    .input('userId', sql.Int, userId)
    .query(
      `IF NOT EXISTS (SELECT 1 FROM fc_workflow_group_members WHERE group_id = @groupId AND user_id = @userId)
         INSERT INTO fc_workflow_group_members (group_id, user_id, created_at)
         VALUES (@groupId, @userId, SYSDATETIME())`,
    );
}

export async function removeGroupMember(groupId: number, userId: number): Promise<boolean> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('groupId', sql.Int, groupId)
    .input('userId', sql.Int, userId)
    .query(`DELETE FROM fc_workflow_group_members WHERE group_id = @groupId AND user_id = @userId`);
  return r.rowsAffected[0] > 0;
}

// ── delegates ─────────────────────────────────────────────────────────────

/** The active delegate user id for a given user, or null. */
export async function getActiveDelegateUserId(userId: number): Promise<number | null> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(
      `SELECT TOP 1 delegate_user_id FROM fc_workflow_delegates
       WHERE user_id = @userId AND active = 1
         AND (from_date IS NULL OR from_date <= CAST(SYSDATETIME() AS DATE))
         AND (to_date IS NULL OR to_date >= CAST(SYSDATETIME() AS DATE))`,
    );
  return r.recordset.length ? (r.recordset[0].delegate_user_id as number) : null;
}

/**
 * User ids that have delegated their authority to `delegateUserId` (i.e. the
 * principals this user currently acts on behalf of).
 */
export async function getPrincipalsForDelegate(delegateUserId: number): Promise<number[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('delegateUserId', sql.Int, delegateUserId)
    .query(
      `SELECT user_id FROM fc_workflow_delegates
       WHERE delegate_user_id = @delegateUserId AND active = 1
         AND (from_date IS NULL OR from_date <= CAST(SYSDATETIME() AS DATE))
         AND (to_date IS NULL OR to_date >= CAST(SYSDATETIME() AS DATE))`,
    );
  return r.recordset.map((row) => row.user_id as number);
}

export async function listActiveDelegates(): Promise<WorkflowDelegate[]> {
  const pool = await getPool();
  const r = await pool
    .request()
    .query(
      `SELECT id, user_id, delegate_user_id, from_date, to_date, active, created_at
       FROM fc_workflow_delegates WHERE active = 1`,
    );
  return r.recordset.map(mapDelegate);
}

export interface NewDelegate {
  userId: number;
  delegateUserId: number;
  fromDate: string | null;
  toDate: string | null;
}

/** Replace any existing active delegate for the user with a new one. */
export async function setDelegate(data: NewDelegate): Promise<WorkflowDelegate> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx)
      .input('userId', sql.Int, data.userId)
      .query(`UPDATE fc_workflow_delegates SET active = 0 WHERE user_id = @userId AND active = 1`);
    const r = await new sql.Request(tx)
      .input('userId', sql.Int, data.userId)
      .input('delegateUserId', sql.Int, data.delegateUserId)
      .input('fromDate', sql.Date, data.fromDate)
      .input('toDate', sql.Date, data.toDate)
      .query(
        `INSERT INTO fc_workflow_delegates
           (user_id, delegate_user_id, from_date, to_date, active, created_at)
         OUTPUT INSERTED.*
         VALUES (@userId, @delegateUserId, @fromDate, @toDate, 1, SYSDATETIME())`,
      );
    await tx.commit();
    return mapDelegate(r.recordset[0]);
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

export async function clearDelegate(userId: number): Promise<boolean> {
  const pool = await getPool();
  const r = await pool
    .request()
    .input('userId', sql.Int, userId)
    .query(`UPDATE fc_workflow_delegates SET active = 0 WHERE user_id = @userId AND active = 1`);
  return r.rowsAffected[0] > 0;
}

/** All open instances (status='pending'), with initiator display name. */
export async function listOpenInstances(): Promise<
  Array<WorkflowInstance & { initiatorName: string | null }>
> {
  const pool = await getPool();
  const r = await pool
    .request()
    .query(
      `SELECT i.id, i.process_id, i.object_type, i.object_id, i.current_step_key,
              i.status, i.assigned_user_id, i.initiated_by, i.due_at, i.escalated_at,
              i.created_at, i.completed_at,
              ${userDisplayNameSql('u')} AS initiator_name
       FROM fc_workflow_instances i
       LEFT JOIN users u ON u.id = i.initiated_by
       WHERE i.status = 'pending'
       ORDER BY i.created_at ASC, i.id ASC`,
    );
  return r.recordset.map((row) => ({
    ...mapInstance(row),
    initiatorName: row.initiator_name ?? null,
  }));
}
