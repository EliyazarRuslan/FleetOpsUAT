/**
 * Removes the Limousine test data: the TEST-ACCOUNT-00x accounts and everything
 * hanging off them — their Limousine jobs (bookings rows with a Job code, plus
 * charges, subcon costs, cancellations, documents and credit claims), their
 * Chauffeur jobs (and charges) and their Master contracts (rates, credits and
 * contract documents cascade). Jobs marked "Demo job — safe to delete." or
 * "Sample completed job — safe to delete." go too, whichever account they are on.
 *
 * Kept: General / Peak rates, Additional charges, Subcon Rates, the Driver / Car /
 * Vehicle type lists, Rates tab names and the Rate Log. Stored file bytes are kept
 * (only the document rows go), as the app does when a file is removed.
 *
 * Dry run (deletes inside a transaction, prints the counts, then rolls back):
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/remove-limousine-test-data.ts
 * Apply (only with explicit sign-off):
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/remove-limousine-test-data.ts --apply
 * Refuses to run unless connected to GBCR_Platform on GBWH03V. Safe to re-run.
 */
import { getPool, sql } from '../src/lib/db';

const APPLY = process.argv.includes('--apply');
const TEST_ACCOUNT_LIKE = 'TEST-ACCOUNT-%';
const DEMO_LIKE = '%Demo job — safe to delete.%';
const SAMPLE_LIKE = '%Sample completed job — safe to delete.%';

// Each step: a label, its table and the DELETE. Table names are constants; values
// are parameters. A table missing on this server is skipped (0 rows).
const STEPS: { label: string; table: string; sql: string }[] = [
  { label: 'Limousine job charge lines', table: 'dbo.fc_limousine_job_charges', sql: 'DELETE FROM dbo.fc_limousine_job_charges WHERE booking_id IN (SELECT id FROM @jobs)' },
  { label: 'Limousine job subcon costs', table: 'dbo.fc_limousine_job_subcon_costs', sql: 'DELETE FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id IN (SELECT id FROM @jobs)' },
  { label: 'Limousine job cancellations', table: 'dbo.fc_limousine_job_cancellations', sql: 'DELETE FROM dbo.fc_limousine_job_cancellations WHERE booking_id IN (SELECT id FROM @jobs)' },
  { label: 'Limousine job documents', table: 'dbo.fc_limousine_job_documents', sql: 'DELETE FROM dbo.fc_limousine_job_documents WHERE booking_id IN (SELECT id FROM @jobs)' },
  { label: 'Credit claims by those jobs', table: 'dbo.fc_limousine_master_credit_claims', sql: 'DELETE FROM dbo.fc_limousine_master_credit_claims WHERE booking_id IN (SELECT id FROM @jobs)' },
  { label: 'Limousine jobs (bookings)', table: 'dbo.bookings', sql: 'DELETE FROM bookings WHERE id IN (SELECT id FROM @jobs)' },
  { label: 'Chauffeur job charge lines', table: 'dbo.fc_chauffeur_job_charges', sql: 'DELETE FROM dbo.fc_chauffeur_job_charges WHERE job_id IN (SELECT id FROM @chauffeur)' },
  { label: 'Chauffeur jobs', table: 'dbo.fc_chauffeur_jobs', sql: 'DELETE FROM dbo.fc_chauffeur_jobs WHERE id IN (SELECT id FROM @chauffeur)' },
  { label: 'Master contracts (rates, credits, documents cascade)', table: 'dbo.fc_limousine_account_master_rates', sql: 'DELETE FROM dbo.fc_limousine_account_master_rates WHERE account_id IN (SELECT id FROM @accounts)' },
  { label: 'Test accounts (PICs and contacts cascade)', table: 'dbo.Limousine', sql: 'DELETE FROM dbo.Limousine WHERE id IN (SELECT id FROM @accounts)' },
];

/** One batch (a parameterised query is its own scope, so the picked ids must live in
 *  the same batch as the deletes): pick, delete step by step, report each count. */
const BATCH = `
  DECLARE @accounts TABLE (id UNIQUEIDENTIFIER PRIMARY KEY);
  DECLARE @jobs TABLE (id UNIQUEIDENTIFIER PRIMARY KEY);
  DECLARE @chauffeur TABLE (id UNIQUEIDENTIFIER PRIMARY KEY);
  DECLARE @counts TABLE (step INT PRIMARY KEY, n INT NOT NULL);
  DECLARE @n INT;

  INSERT INTO @accounts SELECT id FROM dbo.Limousine WHERE account_code LIKE @test_like;
  INSERT INTO @jobs SELECT id FROM bookings
    WHERE notes LIKE N'%Job code: %'
      AND (customer_code IN (SELECT CAST(id AS NVARCHAR(50)) FROM @accounts) OR notes LIKE @demo_like OR notes LIKE @sample_like);
  IF OBJECT_ID('dbo.fc_chauffeur_jobs', 'U') IS NOT NULL
    INSERT INTO @chauffeur SELECT id FROM dbo.fc_chauffeur_jobs
      WHERE account_id IN (SELECT CAST(id AS NVARCHAR(50)) FROM @accounts) OR notes LIKE @demo_like OR notes LIKE @sample_like;

  ${STEPS.map((s, i) => `
  SET @n = 0;
  IF OBJECT_ID('${s.table}', 'U') IS NOT NULL BEGIN ${s.sql}; SET @n = @@ROWCOUNT; END;
  INSERT INTO @counts VALUES (${i}, @n);`).join('')}

  SELECT (SELECT COUNT(*) FROM @accounts) AS accounts, (SELECT COUNT(*) FROM @jobs) AS jobs, (SELECT COUNT(*) FROM @chauffeur) AS chauffeur;
  SELECT step, n FROM @counts ORDER BY step;
`;

async function run() {
  const pool = await getPool();
  const target = await pool.request().query<{ database_name: string; server_name: string }>(
    `SELECT DB_NAME() AS database_name, CAST(SERVERPROPERTY('MachineName') AS NVARCHAR(128)) AS server_name`);
  const { database_name: database, server_name: server } = target.recordset[0] ?? {};
  if (database !== 'GBCR_Platform' || !server?.toUpperCase().startsWith('GBWH03V')) {
    throw new Error(`Refusing to remove Limousine test data on ${server ?? 'unknown server'}/${database ?? 'unknown database'}`);
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await new sql.Request(tx)
      .input('test_like', sql.NVarChar(50), TEST_ACCOUNT_LIKE)
      .input('demo_like', sql.NVarChar(100), DEMO_LIKE)
      .input('sample_like', sql.NVarChar(100), SAMPLE_LIKE)
      .query(BATCH);
    const sets = result.recordsets as unknown as [{ accounts: number; jobs: number; chauffeur: number }[], { step: number; n: number }[]];
    const p = sets[0][0];
    console.log(`Target ${server}/${database}: ${p.accounts} test accounts, ${p.jobs} Limousine jobs, ${p.chauffeur} Chauffeur jobs.`);
    for (const { step, n } of sets[1]) console.log(`  ${STEPS[step].label}: ${n}`);

    if (APPLY) { await tx.commit(); console.log('Applied: Limousine test data removed.'); }
    else { await tx.rollback(); console.log('Dry run: nothing saved. Re-run with --apply to remove.'); }
  } catch (error) {
    await tx.rollback().catch((e) => console.error('rollback failed:', e));
    throw error;
  }
  process.exit(0);
}

run().catch((error) => { console.error(error); process.exit(1); });
