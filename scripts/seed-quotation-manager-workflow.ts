/**
 * Seed the manager-level quotation approval process GB_QUOTA_MGR into the
 * generic `fc_workflow_*` engine (vendor portal, spec §6.1).
 *
 *   GB_QUOTA_MGR — QUOTATION (enabled=1, active=0), one APPROVAL step assigned
 *                  to ROLE `manager`.
 *
 * Why active=0: UX_wf_proc_active allows only one active+enabled process per
 * object type, and GB_QUOTA must stay the default for QUOTATION. Vendor
 * submissions above the manager threshold pick this process explicitly via
 * engine.startInstance({ processKey: 'GB_QUOTA_MGR' }); getProcessByKey only
 * requires enabled=1.
 *
 * Dry run by default: prints what would be inserted and the active users who
 * hold the `manager` role (users.role or the users.roles CSV). Writes only with
 * `--apply`. Fully idempotent — process and steps are guarded by existence
 * checks. All SQL is parameterized.
 *
 * Run: npx tsx scripts/seed-quotation-manager-workflow.ts [--apply]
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

const MANAGER_ROLE = 'manager';

const PROCESS: ProcessDef = {
  processKey: 'GB_QUOTA_MGR',
  name: 'Quotation Approval — Manager (over threshold)',
  description:
    'Workshop quotations whose vendor cost before GST exceeds the manager threshold (default $1,000).',
  objectType: 'QUOTATION',
  enabled: 1,
  active: 0,
  steps: APPROVAL_FLOW('ROLE', MANAGER_ROLE),
};

const APPLY = process.argv.includes('--apply');

async function findProcessId(pool: ConnectionPool, key: string): Promise<number | null> {
  const r = await pool
    .request()
    .input('key', sql.VarChar(40), key)
    .query<{ id: number }>('SELECT id FROM fc_workflow_processes WHERE process_key = @key');
  return r.recordset[0]?.id ?? null;
}

/** Insert the process if its process_key is absent; return its id (null on dry run). */
async function ensureProcess(pool: ConnectionPool, def: ProcessDef): Promise<number | null> {
  const existingId = await findProcessId(pool, def.processKey);
  if (existingId != null) {
    console.info(`• process ${def.processKey} exists (id=${existingId}) — skip`);
    return existingId;
  }
  if (!APPLY) {
    console.info(
      `[dry-run] would create process ${def.processKey} "${def.name}" ` +
        `(object_type=${def.objectType}, enabled=${def.enabled}, active=${def.active})`,
    );
    return null;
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

async function stepExists(pool: ConnectionPool, processId: number, stepKey: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('processId', sql.Int, processId)
    .input('stepKey', sql.VarChar(40), stepKey)
    .query('SELECT 1 FROM fc_workflow_steps WHERE process_id = @processId AND step_key = @stepKey');
  return r.recordset.length > 0;
}

/** Insert each step that does not yet exist for the process. */
async function ensureSteps(
  pool: ConnectionPool,
  processId: number | null,
  steps: StepDef[],
): Promise<number> {
  let created = 0;
  for (const step of steps) {
    if (processId != null && (await stepExists(pool, processId, step.stepKey))) continue;
    if (!APPLY || processId == null) {
      console.info(
        `[dry-run] would create step ${step.stepKey} (${step.stepType}` +
          `${step.assigneeType ? `, ${step.assigneeType} ${step.assigneeRef}` : ''})`,
      );
      created += 1;
      continue;
    }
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

/**
 * Active users holding the manager role. Roles live in users.role (primary)
 * and users.roles (CSV, multi-role); match either, exact token in the CSV.
 */
async function listManagers(
  pool: ConnectionPool,
): Promise<Array<{ id: number; full_name: string | null; email: string }>> {
  const r = await pool
    .request()
    .input('role', sql.VarChar(30), MANAGER_ROLE)
    .query<{ id: number; full_name: string | null; email: string }>(`
      SELECT id, full_name, email
      FROM users
      WHERE status = 'active'
        AND (role = @role
             OR ',' + REPLACE(ISNULL(roles, ''), ' ', '') + ',' LIKE '%,' + @role + ',%')
      ORDER BY id ASC
    `);
  return r.recordset;
}

async function main(): Promise<void> {
  const pool = await getPool();
  console.info(APPLY ? 'MODE: --apply (writes enabled)' : 'MODE: dry run (pass --apply to write)');

  const processId = await ensureProcess(pool, PROCESS);
  const steps = await ensureSteps(pool, processId, PROCESS.steps);

  const managers = await listManagers(pool);
  console.info('──────────────────────────────────────────────');
  if (managers.length === 0) {
    console.warn('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
    console.warn(`WARNING: no active user holds role "${MANAGER_ROLE}".`);
    console.warn('Quotations routed to GB_QUOTA_MGR will have NO approver until');
    console.warn("Ben's FleetOps login is given the manager role.");
    console.warn('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  } else {
    console.info(`active "${MANAGER_ROLE}" users (${managers.length}):`);
    for (const m of managers) console.info(`  - #${m.id} ${m.full_name ?? '(no name)'} <${m.email}>`);
  }
  console.info('──────────────────────────────────────────────');
  console.info(`process ${PROCESS.processKey}: ${processId != null ? `id=${processId}` : 'to create'}`);
  console.info(`steps ${APPLY ? 'created' : 'to create'}: ${steps}`);
  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('seed failed:', e);
  process.exit(1);
});
