/**
 * Module F (Claims/Billing/Incentives) — Layer 0.
 *
 * Seeds the GB_BILL workflow process into the generic `fc_workflow_*` engine so
 * customer bills (object_type CUSTOMER_BILL) route through a single finance
 * approval step:
 *   START → APPROVAL (ROLE 'finance') → APPROVED | REJECTED
 *
 * The CUSTOMER_BILL object type is added to the engine's WorkflowObjectType
 * union by another agent; this seed only writes the literal string — no import.
 *
 * Run this AFTER migrate-customer-bills.ts (and after the workflow engine
 * migration that created fc_workflow_*).
 *
 * Fully idempotent — the process / each step is guarded by an existence check,
 * so the script is safe to re-run. All SQL is parameterized.
 *
 * Run: npx tsx scripts/seed-customer-bill-workflow.ts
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

const GB_BILL: ProcessDef = {
  processKey: 'GB_BILL',
  name: 'Customer Bill Approval',
  description: 'Customer bill approval routed to the finance role.',
  objectType: 'CUSTOMER_BILL',
  enabled: 1,
  active: 1,
  steps: [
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
      assigneeType: 'ROLE',
      assigneeRef: 'finance',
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
  ],
};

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

async function main(): Promise<void> {
  const pool = await getPool();

  const before = await pool
    .request()
    .input('key', sql.VarChar(40), GB_BILL.processKey)
    .query('SELECT 1 FROM fc_workflow_processes WHERE process_key = @key');

  const processId = await ensureProcess(pool, GB_BILL);
  const stepsCreated = await ensureSteps(pool, processId, GB_BILL.steps);

  console.info('──────────────────────────────────────────────');
  console.info(`process created : ${before.recordset.length === 0 ? 1 : 0}`);
  console.info(`steps created   : ${stepsCreated}`);
  console.info('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('seed failed:', e);
  process.exit(1);
});
