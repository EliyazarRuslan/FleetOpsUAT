/**
 * Seed Wave-1 workflow process definitions into the generic `fc_workflow_*`
 * engine (tables created by scripts/migrate-workflow-engine.ts).
 *
 * Seeds three processes:
 *   1. GB_QUOTA    — QUOTATION         (enabled, active)  + group QUOTATION_APPROVERS
 *                    migrated from fc_quotation_approvers, + backfill of PENDING
 *                    quotations into open instances.
 *   2. GB_REOPEN   — DETAILING_REOPEN  (enabled, active)  + empty group
 *                    REOPEN_APPROVERS (members managed later in Settings; the
 *                    route keeps a legacy requireRole pre-check during the
 *                    transition), + backfill of PENDING reopen requests.
 *   3. GB_SELFREG  — USER_REGISTRATION (DORMANT: enabled=0, active=1) — the
 *                    auto-active SSO path is unchanged; this process is staged
 *                    for a future manual-approval registration flow. No backfill.
 *
 * FUTURE object types deliberately NOT seeded here (their modules are not yet
 * ready): ACCIDENT_CLAIM (module 0%), WORK_ORDER, VEHICLE_STATUS.
 *
 * Fully idempotent — every process / step / group / member / instance is
 * guarded by an existence check, so the script is safe to re-run. All SQL is
 * parameterized.
 *
 * Run: npx tsx scripts/seed-workflow-processes.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import type { ConnectionPool } from 'mssql';

interface StepDef {
  stepKey: string;
  name: string;
  sequence: number;
  stepType: 'START' | 'APPROVAL' | 'TERMINAL';
  requiresApproval: 0 | 1;
  assigneeType: 'GROUP' | 'ROLE' | 'USER' | null;
  assigneeRef: string | null;
  onApproveStepKey: string | null;
  onRejectStepKey: string | null;
  terminalStatus: string | null;
}

interface ProcessDef {
  processKey: string;
  name: string;
  description: string;
  objectType: string;
  enabled: 0 | 1;
  active: 0 | 1;
  steps: StepDef[];
}

const APPROVAL_FLOW = (
  assigneeType: StepDef['assigneeType'],
  assigneeRef: string,
): StepDef[] => [
  {
    stepKey: 'START',
    name: 'Start',
    sequence: 10,
    stepType: 'START',
    requiresApproval: 0,
    assigneeType: null,
    assigneeRef: null,
    onApproveStepKey: 'APPROVAL',
    onRejectStepKey: null,
    terminalStatus: null,
  },
  {
    stepKey: 'APPROVAL',
    name: 'Approval',
    sequence: 20,
    stepType: 'APPROVAL',
    requiresApproval: 1,
    assigneeType,
    assigneeRef,
    onApproveStepKey: 'APPROVED',
    onRejectStepKey: 'REJECTED',
    terminalStatus: null,
  },
  {
    stepKey: 'APPROVED',
    name: 'Approved',
    sequence: 30,
    stepType: 'TERMINAL',
    requiresApproval: 0,
    assigneeType: null,
    assigneeRef: null,
    onApproveStepKey: null,
    onRejectStepKey: null,
    terminalStatus: 'approved',
  },
  {
    stepKey: 'REJECTED',
    name: 'Rejected',
    sequence: 40,
    stepType: 'TERMINAL',
    requiresApproval: 0,
    assigneeType: null,
    assigneeRef: null,
    onApproveStepKey: null,
    onRejectStepKey: null,
    terminalStatus: 'rejected',
  },
];

const PROCESSES: ProcessDef[] = [
  {
    processKey: 'GB_QUOTA',
    name: 'Quotation Approval',
    description: 'Workshop quotation approval routed to the quotation approver pool.',
    objectType: 'QUOTATION',
    enabled: 1,
    active: 1,
    steps: APPROVAL_FLOW('GROUP', 'QUOTATION_APPROVERS'),
  },
  {
    processKey: 'GB_REOPEN',
    name: 'Detailing Reopen Approval',
    description: 'Approval for a runner request to reopen a completed detailing job.',
    objectType: 'DETAILING_REOPEN',
    enabled: 1,
    active: 1,
    steps: APPROVAL_FLOW('GROUP', 'REOPEN_APPROVERS'),
  },
  {
    processKey: 'GB_SELFREG',
    name: 'User Self-Registration Approval',
    description: 'Dormant: manual approval of self-registered users (SSO auto-active path unchanged).',
    objectType: 'USER_REGISTRATION',
    enabled: 0,
    active: 1,
    steps: APPROVAL_FLOW('ROLE', 'super_admin'),
  },
];

async function tableExists(pool: ConnectionPool, name: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('name', sql.NVarChar(128), name)
    .query('SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = @name');
  return r.recordset.length > 0;
}

/** Insert a process if its process_key is absent; return its id either way. */
async function ensureProcess(pool: ConnectionPool, def: ProcessDef): Promise<number> {
  const existing = await pool
    .request()
    .input('key', sql.VarChar(40), def.processKey)
    .query('SELECT id FROM fc_workflow_processes WHERE process_key = @key');
  if (existing.recordset.length > 0) {
    console.info(`• process ${def.processKey} exists — skip`);
    return existing.recordset[0].id;
  }
  const inserted = await pool
    .request()
    .input('key', sql.VarChar(40), def.processKey)
    .input('name', sql.NVarChar(120), def.name)
    .input('description', sql.NVarChar(500), def.description)
    .input('objectType', sql.VarChar(40), def.objectType)
    .input('enabled', sql.Bit, def.enabled)
    .input('active', sql.Bit, def.active)
    .query(`
      INSERT INTO fc_workflow_processes
        (process_key, name, description, object_type, revision, enabled, active)
      OUTPUT INSERTED.id
      VALUES (@key, @name, @description, @objectType, 1, @enabled, @active)
    `);
  console.info(`✓ created process ${def.processKey} (id=${inserted.recordset[0].id})`);
  return inserted.recordset[0].id;
}

/** Insert each step that does not yet exist for the process. */
async function ensureSteps(
  pool: ConnectionPool,
  processId: number,
  steps: StepDef[],
): Promise<number> {
  let created = 0;
  for (const step of steps) {
    const existing = await pool
      .request()
      .input('processId', sql.Int, processId)
      .input('stepKey', sql.VarChar(40), step.stepKey)
      .query(
        'SELECT 1 FROM fc_workflow_steps WHERE process_id = @processId AND step_key = @stepKey',
      );
    if (existing.recordset.length > 0) continue;
    await pool
      .request()
      .input('processId', sql.Int, processId)
      .input('stepKey', sql.VarChar(40), step.stepKey)
      .input('name', sql.NVarChar(120), step.name)
      .input('sequence', sql.Int, step.sequence)
      .input('stepType', sql.VarChar(20), step.stepType)
      .input('requiresApproval', sql.Bit, step.requiresApproval)
      .input('assigneeType', sql.VarChar(10), step.assigneeType)
      .input('assigneeRef', sql.NVarChar(100), step.assigneeRef)
      .input('onApprove', sql.VarChar(40), step.onApproveStepKey)
      .input('onReject', sql.VarChar(40), step.onRejectStepKey)
      .input('terminalStatus', sql.VarChar(20), step.terminalStatus)
      .query(`
        INSERT INTO fc_workflow_steps
          (process_id, step_key, name, sequence, step_type, requires_approval,
           assignee_type, assignee_ref, on_approve_step_key, on_reject_step_key,
           terminal_status)
        VALUES
          (@processId, @stepKey, @name, @sequence, @stepType, @requiresApproval,
           @assigneeType, @assigneeRef, @onApprove, @onReject, @terminalStatus)
      `);
    created += 1;
  }
  return created;
}

/** Insert a group if its group_key is absent; return its id either way. */
async function ensureGroup(
  pool: ConnectionPool,
  groupKey: string,
  name: string,
): Promise<number> {
  const existing = await pool
    .request()
    .input('key', sql.VarChar(40), groupKey)
    .query('SELECT id FROM fc_workflow_groups WHERE group_key = @key');
  if (existing.recordset.length > 0) {
    console.info(`• group ${groupKey} exists — skip`);
    return existing.recordset[0].id;
  }
  const inserted = await pool
    .request()
    .input('key', sql.VarChar(40), groupKey)
    .input('name', sql.NVarChar(120), name)
    .query(`
      INSERT INTO fc_workflow_groups (group_key, name)
      OUTPUT INSERTED.id
      VALUES (@key, @name)
    `);
  console.info(`✓ created group ${groupKey} (id=${inserted.recordset[0].id})`);
  return inserted.recordset[0].id;
}

/**
 * Migrate fc_quotation_approvers rows into the QUOTATION_APPROVERS group,
 * skipping users already members. Guarded if fc_quotation_approvers is absent.
 */
async function migrateQuotationApprovers(
  pool: ConnectionPool,
  groupId: number,
): Promise<number> {
  if (!(await tableExists(pool, 'fc_quotation_approvers'))) {
    console.info('• fc_quotation_approvers missing — skip member migration');
    return 0;
  }
  const result = await pool
    .request()
    .input('groupId', sql.Int, groupId)
    .query(`
      INSERT INTO fc_workflow_group_members (group_id, user_id)
      SELECT @groupId, qa.user_id
      FROM fc_quotation_approvers qa
      WHERE NOT EXISTS (
        SELECT 1 FROM fc_workflow_group_members m
        WHERE m.group_id = @groupId AND m.user_id = qa.user_id
      )
    `);
  const count = result.rowsAffected[0] ?? 0;
  console.info(`✓ migrated ${count} quotation approver member(s)`);
  return count;
}

interface BackfillRow {
  objectId: string;
  assignedUserId: number | null;
  initiatedBy: number;
}

/** Insert an instance (at APPROVAL) + a START action for one backfill row. */
async function backfillInstance(
  pool: ConnectionPool,
  processId: number,
  objectType: string,
  row: BackfillRow,
): Promise<boolean> {
  const open = await pool
    .request()
    .input('objectType', sql.VarChar(40), objectType)
    .input('objectId', sql.NVarChar(100), row.objectId)
    .query(`
      SELECT 1 FROM fc_workflow_instances
      WHERE object_type = @objectType AND object_id = @objectId AND status = 'pending'
    `);
  if (open.recordset.length > 0) return false;

  const inserted = await pool
    .request()
    .input('processId', sql.Int, processId)
    .input('objectType', sql.VarChar(40), objectType)
    .input('objectId', sql.NVarChar(100), row.objectId)
    .input('assignedUserId', sql.Int, row.assignedUserId)
    .input('initiatedBy', sql.Int, row.initiatedBy)
    .query(`
      INSERT INTO fc_workflow_instances
        (process_id, object_type, object_id, current_step_key, status,
         assigned_user_id, initiated_by)
      OUTPUT INSERTED.id
      VALUES
        (@processId, @objectType, @objectId, 'APPROVAL', 'pending',
         @assignedUserId, @initiatedBy)
    `);
  const instanceId: number = inserted.recordset[0].id;

  await pool
    .request()
    .input('instanceId', sql.Int, instanceId)
    .input('actorUserId', sql.Int, row.initiatedBy)
    .query(`
      INSERT INTO fc_workflow_actions
        (instance_id, from_step_key, to_step_key, action, actor_user_id, comment)
      VALUES
        (@instanceId, 'START', 'APPROVAL', 'START', @actorUserId,
         'Backfilled from existing PENDING record by seed-workflow-processes.')
    `);
  return true;
}

/** Backfill PENDING quotations as open QUOTATION instances. */
async function backfillQuotations(pool: ConnectionPool, processId: number): Promise<number> {
  if (!(await tableExists(pool, 'quotations'))) {
    console.info('• quotations table missing — skip quotation backfill');
    return 0;
  }
  const pending = await pool.request().query<{
    id: number;
    assigned_approver: number | null;
    created_by: number | null;
  }>(`
    SELECT id, assigned_approver, created_by
    FROM quotations
    WHERE status = 'PENDING'
  `);

  let count = 0;
  for (const r of pending.recordset) {
    // initiated_by is NOT NULL; created_by is the natural initiator. Skip rows
    // with no resolvable initiator rather than fabricate one.
    if (r.created_by == null) {
      console.info(`  · quotation ${r.id}: no created_by — skip backfill`);
      continue;
    }
    const did = await backfillInstance(pool, processId, 'QUOTATION', {
      objectId: String(r.id),
      assignedUserId: r.assigned_approver ?? null,
      initiatedBy: r.created_by,
    });
    if (did) count += 1;
  }
  console.info(`✓ backfilled ${count} quotation instance(s)`);
  return count;
}

/**
 * Backfill PENDING detailing reopen requests. `reopen_requested_by` holds a
 * display name / email string (see mobile reopen route), not a user id, so we
 * resolve it against users.full_name / users.email; unresolvable rows are
 * skipped safely (instances.initiated_by is NOT NULL).
 */
async function backfillReopens(pool: ConnectionPool, processId: number): Promise<number> {
  if (!(await tableExists(pool, 'fc_detailing_jobs'))) {
    console.info('• fc_detailing_jobs table missing — skip reopen backfill');
    return 0;
  }
  const pending = await pool.request().query<{
    id: string;
    reopen_requested_by: string | null;
  }>(`
    SELECT id, reopen_requested_by
    FROM fc_detailing_jobs
    WHERE reopen_status = 'PENDING'
  `);

  let count = 0;
  for (const r of pending.recordset) {
    const requestedBy = r.reopen_requested_by?.trim();
    if (!requestedBy) {
      console.info(`  · reopen ${r.id}: no requested_by — skip backfill`);
      continue;
    }
    const resolved = await pool
      .request()
      .input('needle', sql.NVarChar(255), requestedBy)
      .query<{ id: number }>(`
        SELECT TOP 1 id FROM users
        WHERE full_name = @needle OR LOWER(email) = LOWER(@needle)
        ORDER BY id ASC
      `);
    const initiatedBy = resolved.recordset[0]?.id;
    if (initiatedBy == null) {
      console.info(`  · reopen ${r.id}: requester "${requestedBy}" unresolved — skip backfill`);
      continue;
    }
    const did = await backfillInstance(pool, processId, 'DETAILING_REOPEN', {
      objectId: String(r.id),
      assignedUserId: null,
      initiatedBy,
    });
    if (did) count += 1;
  }
  console.info(`✓ backfilled ${count} reopen instance(s)`);
  return count;
}

async function main(): Promise<void> {
  const pool = await getPool();

  let processesCreated = 0;
  let stepsCreated = 0;

  const processIds = new Map<string, number>();
  for (const def of PROCESSES) {
    const before = await pool
      .request()
      .input('key', sql.VarChar(40), def.processKey)
      .query('SELECT 1 FROM fc_workflow_processes WHERE process_key = @key');
    const id = await ensureProcess(pool, def);
    processIds.set(def.processKey, id);
    if (before.recordset.length === 0) processesCreated += 1;
    stepsCreated += await ensureSteps(pool, id, def.steps);
  }

  // ── Groups ─────────────────────────────────────────────────────────────────
  const quotaGroupId = await ensureGroup(pool, 'QUOTATION_APPROVERS', 'Quotation Approvers');
  await ensureGroup(pool, 'REOPEN_APPROVERS', 'Detailing Reopen Approvers');

  // ── Member migration ─────────────────────────────────────────────────────────
  const membersMigrated = await migrateQuotationApprovers(pool, quotaGroupId);

  // ── Backfill open instances ──────────────────────────────────────────────────
  const quotaInstances = await backfillQuotations(pool, processIds.get('GB_QUOTA')!);
  const reopenInstances = await backfillReopens(pool, processIds.get('GB_REOPEN')!);

  console.info('──────────────────────────────────────────────');
  console.info(`processes created   : ${processesCreated}`);
  console.info(`steps created       : ${stepsCreated}`);
  console.info(`groups ensured      : QUOTATION_APPROVERS, REOPEN_APPROVERS`);
  console.info(`members migrated    : ${membersMigrated}`);
  console.info(`quotation backfilled: ${quotaInstances}`);
  console.info(`reopen backfilled   : ${reopenInstances}`);
  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('seed failed:', e);
  process.exit(1);
});
