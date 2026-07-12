/**
 * One-off migration: add SLA/escalation columns to fc_workflow_steps and
 * fc_workflow_instances, and relax fc_workflow_actions.actor_user_id to allow
 * NULL (ESCALATE actions are system actions inserted with no human actor —
 * see D-02 in 02-RESEARCH.md). Idempotent — safe to re-run.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * ⚠️  HARD DEPLOY PREREQUISITE — RUN THIS BEFORE DEPLOYING THE PHASE-02 CODE.
 *
 * src/server/workflow/repository.ts unconditionally SELECTs/INSERTs the
 * columns added here (sla_minutes, escalate_to_type, escalate_to_ref, due_at,
 * escalated_at). If the phase-02 code reaches an environment before this
 * migration runs, EVERY workflow read and write throws "Invalid column name"
 * — a full approval-engine outage (My Approvals, approve/reject, quotations),
 * not a graceful degradation. Likewise, until relaxActorUserIdNull() runs,
 * every ESCALATE insert violates the actor_user_id NOT NULL constraint.
 *
 * Release order: 1) run this script against the target DB, 2) deploy.
 * (WR-04 in 02-REVIEW.md — accepted as a documented deploy prerequisite.)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Run: npx tsx scripts/migrate-workflow-sla.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

interface ColumnSpec {
  name: string;
  ddl: string;
}

// fc_workflow_steps.escalate_to_ref mirrors the existing assignee_ref
// NVARCHAR(100) column width; escalate_to_type mirrors assignee_type VARCHAR(10).
const STEP_COLUMNS: ColumnSpec[] = [
  { name: 'sla_minutes', ddl: 'sla_minutes INT NULL' },
  { name: 'escalate_to_type', ddl: 'escalate_to_type VARCHAR(10) NULL' },
  { name: 'escalate_to_ref', ddl: 'escalate_to_ref NVARCHAR(100) NULL' },
];

const INSTANCE_COLUMNS: ColumnSpec[] = [
  { name: 'due_at', ddl: 'due_at DATETIME2 NULL' },
  { name: 'escalated_at', ddl: 'escalated_at DATETIME2 NULL' },
];

type Pool = Awaited<ReturnType<typeof getPool>>;

async function addColumns(pool: Pool, table: string, columns: ColumnSpec[]): Promise<void> {
  for (const col of columns) {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${table}' AND COLUMN_NAME = '${col.name}'`,
      );
    if (exists.recordset.length === 0) {
      await pool.request().query(`ALTER TABLE ${table} ADD ${col.ddl}`);
      console.log(`✓ added ${table}.${col.name}`);
    } else {
      console.log(`• ${table}.${col.name} already exists — skip`);
    }
  }
}

/**
 * The live schema created fc_workflow_actions.actor_user_id as `INT NOT NULL`
 * (see scripts/migrate-workflow-engine.ts). ESCALATE rows are system actions
 * inserted with a NULL actor (D-02), so without this relaxation every
 * escalation insert throws a NOT NULL constraint violation. Guarded by an
 * IS_NULLABLE check so re-running this migration is a safe no-op.
 */
async function relaxActorUserIdNull(pool: Pool): Promise<void> {
  const r = await pool
    .request()
    .query(
      `SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_NAME = 'fc_workflow_actions' AND COLUMN_NAME = 'actor_user_id'`,
    );
  const isNullable = r.recordset[0]?.IS_NULLABLE === 'YES';
  if (isNullable) {
    console.log('• fc_workflow_actions.actor_user_id already nullable — skip');
    return;
  }
  await pool
    .request()
    .query(`ALTER TABLE fc_workflow_actions ALTER COLUMN actor_user_id INT NULL`);
  console.log('✓ relaxed fc_workflow_actions.actor_user_id to allow NULL');
}

async function main() {
  const pool = await getPool();
  await addColumns(pool, 'fc_workflow_steps', STEP_COLUMNS);
  await addColumns(pool, 'fc_workflow_instances', INSTANCE_COLUMNS);
  await relaxActorUserIdNull(pool);
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
