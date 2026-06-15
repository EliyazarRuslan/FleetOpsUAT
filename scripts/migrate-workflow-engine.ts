/**
 * One-off migration: Maximo-inspired workflow engine.
 *
 * Creates the six `fc_workflow_*` tables that back a generic, object-agnostic
 * approval engine:
 *   - fc_workflow_processes    process definitions (one active per object type)
 *   - fc_workflow_steps        ordered steps of a process (graph via *_step_key)
 *   - fc_workflow_groups       named assignee groups
 *   - fc_workflow_group_members members of a group (user_id refs users.id, NO FK)
 *   - fc_workflow_instances    a live run of a process against one object
 *   - fc_workflow_actions      audit log of every transition
 *   - fc_workflow_delegates    out-of-office delegation
 *
 * Idempotent — every CREATE is guarded by INFORMATION_SCHEMA / sys.indexes
 * existence checks, so re-running is safe.
 *
 * Run: npx tsx scripts/migrate-workflow-engine.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import type { ConnectionPool } from 'mssql';

async function tableExists(pool: ConnectionPool, name: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('name', sql.NVarChar(128), name)
    .query('SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = @name');
  return r.recordset.length > 0;
}

async function indexExists(pool: ConnectionPool, name: string): Promise<boolean> {
  const r = await pool
    .request()
    .input('name', sql.NVarChar(128), name)
    .query('SELECT 1 FROM sys.indexes WHERE name = @name');
  return r.recordset.length > 0;
}

async function createTable(pool: ConnectionPool, name: string, ddl: string): Promise<void> {
  if (await tableExists(pool, name)) {
    console.log(`• ${name} exists — skip`);
    return;
  }
  await pool.request().query(ddl);
  console.log(`✓ created ${name}`);
}

async function createIndex(pool: ConnectionPool, name: string, ddl: string): Promise<void> {
  if (await indexExists(pool, name)) {
    console.log(`• index ${name} exists — skip`);
    return;
  }
  await pool.request().query(ddl);
  console.log(`✓ created index ${name}`);
}

async function main(): Promise<void> {
  const pool = await getPool();

  // ── fc_workflow_processes ────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_workflow_processes',
    `CREATE TABLE fc_workflow_processes (
       id INT IDENTITY(1,1) PRIMARY KEY,
       process_key VARCHAR(40) NOT NULL,
       name NVARCHAR(120) NOT NULL,
       description NVARCHAR(500) NULL,
       object_type VARCHAR(40) NOT NULL,
       revision INT NOT NULL DEFAULT 1,
       enabled BIT NOT NULL DEFAULT 1,
       active BIT NOT NULL DEFAULT 1,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       CONSTRAINT UQ_wf_proc_key_rev UNIQUE (process_key, revision)
     )`,
  );
  await createIndex(
    pool,
    'UX_wf_proc_active',
    `CREATE UNIQUE INDEX UX_wf_proc_active
       ON fc_workflow_processes (object_type)
       WHERE active = 1 AND enabled = 1`,
  );
  await createIndex(
    pool,
    'IX_wf_proc_object',
    `CREATE INDEX IX_wf_proc_object
       ON fc_workflow_processes (object_type, enabled, active)`,
  );

  // ── fc_workflow_steps ────────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_workflow_steps',
    `CREATE TABLE fc_workflow_steps (
       id INT IDENTITY(1,1) PRIMARY KEY,
       process_id INT NOT NULL,
       step_key VARCHAR(40) NOT NULL,
       name NVARCHAR(120) NOT NULL,
       sequence INT NOT NULL,
       step_type VARCHAR(20) NOT NULL DEFAULT 'APPROVAL',
       requires_approval BIT NOT NULL DEFAULT 1,
       assignee_type VARCHAR(10) NULL,
       assignee_ref NVARCHAR(100) NULL,
       on_approve_step_key VARCHAR(40) NULL,
       on_reject_step_key VARCHAR(40) NULL,
       terminal_status VARCHAR(20) NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       CONSTRAINT FK_wf_steps_process FOREIGN KEY (process_id)
         REFERENCES fc_workflow_processes (id) ON DELETE CASCADE,
       CONSTRAINT UQ_wf_steps_key UNIQUE (process_id, step_key)
     )`,
  );
  await createIndex(
    pool,
    'IX_wf_steps_seq',
    `CREATE INDEX IX_wf_steps_seq ON fc_workflow_steps (process_id, sequence)`,
  );

  // ── fc_workflow_groups ───────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_workflow_groups',
    `CREATE TABLE fc_workflow_groups (
       id INT IDENTITY(1,1) PRIMARY KEY,
       group_key VARCHAR(40) NOT NULL UNIQUE,
       name NVARCHAR(120) NOT NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
     )`,
  );

  // ── fc_workflow_group_members (user_id refs users.id — intentionally NO FK) ─
  await createTable(
    pool,
    'fc_workflow_group_members',
    `CREATE TABLE fc_workflow_group_members (
       id INT IDENTITY(1,1) PRIMARY KEY,
       group_id INT NOT NULL,
       user_id INT NOT NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       CONSTRAINT FK_wf_group_members_group FOREIGN KEY (group_id)
         REFERENCES fc_workflow_groups (id) ON DELETE CASCADE,
       CONSTRAINT UQ_wf_group_members UNIQUE (group_id, user_id)
     )`,
  );

  // ── fc_workflow_instances ────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_workflow_instances',
    `CREATE TABLE fc_workflow_instances (
       id INT IDENTITY(1,1) PRIMARY KEY,
       process_id INT NOT NULL,
       object_type VARCHAR(40) NOT NULL,
       object_id NVARCHAR(100) NOT NULL,
       current_step_key VARCHAR(40) NULL,
       status VARCHAR(20) NOT NULL DEFAULT 'pending',
       assigned_user_id INT NULL,
       initiated_by INT NOT NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       completed_at DATETIME2 NULL,
       CONSTRAINT FK_wf_inst_process FOREIGN KEY (process_id)
         REFERENCES fc_workflow_processes (id)
     )`,
  );
  await createIndex(
    pool,
    'UX_wf_inst_open',
    `CREATE UNIQUE INDEX UX_wf_inst_open
       ON fc_workflow_instances (object_type, object_id)
       WHERE status = 'pending'`,
  );
  await createIndex(
    pool,
    'IX_wf_inst_object',
    `CREATE INDEX IX_wf_inst_object ON fc_workflow_instances (object_type, object_id)`,
  );
  await createIndex(
    pool,
    'IX_wf_inst_status',
    `CREATE INDEX IX_wf_inst_status ON fc_workflow_instances (status)`,
  );
  await createIndex(
    pool,
    'IX_wf_inst_assignee',
    `CREATE INDEX IX_wf_inst_assignee ON fc_workflow_instances (assigned_user_id)`,
  );

  // ── fc_workflow_actions ──────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_workflow_actions',
    `CREATE TABLE fc_workflow_actions (
       id INT IDENTITY(1,1) PRIMARY KEY,
       instance_id INT NOT NULL,
       from_step_key VARCHAR(40) NULL,
       to_step_key VARCHAR(40) NULL,
       action VARCHAR(20) NOT NULL,
       actor_user_id INT NOT NULL,
       comment NVARCHAR(1000) NULL,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
       CONSTRAINT FK_wf_actions_instance FOREIGN KEY (instance_id)
         REFERENCES fc_workflow_instances (id) ON DELETE CASCADE
     )`,
  );
  await createIndex(
    pool,
    'IX_wf_actions_instance',
    `CREATE INDEX IX_wf_actions_instance ON fc_workflow_actions (instance_id, created_at)`,
  );
  await createIndex(
    pool,
    'IX_wf_actions_actor',
    `CREATE INDEX IX_wf_actions_actor ON fc_workflow_actions (actor_user_id)`,
  );

  // ── fc_workflow_delegates ────────────────────────────────────────────────
  await createTable(
    pool,
    'fc_workflow_delegates',
    `CREATE TABLE fc_workflow_delegates (
       id INT IDENTITY(1,1) PRIMARY KEY,
       user_id INT NOT NULL,
       delegate_user_id INT NOT NULL,
       from_date DATE NULL,
       to_date DATE NULL,
       active BIT NOT NULL DEFAULT 1,
       created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
     )`,
  );
  await createIndex(
    pool,
    'UX_wf_delegate_active',
    `CREATE UNIQUE INDEX UX_wf_delegate_active
       ON fc_workflow_delegates (user_id)
       WHERE active = 1`,
  );

  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
