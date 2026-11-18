/**
 * Add Account Code storage and seed three fictional Limousine accounts.
 *
 * Dry run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/seed-limousine-test-accounts.ts
 * Apply:   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/seed-limousine-test-accounts.ts --apply
 * The script refuses to run unless connected to GBCR_Platform on GBWH03V.
 */
import { getPool, sql } from '../src/lib/db';

const APPLY = process.argv.includes('--apply');
const SAMPLE_ACCOUNTS = [
  {
    code: 'TEST-ACCOUNT-001',
    company: 'Example Mobility Pte Ltd',
    contact: { prefix: 'Ms.', first: 'Alex', last: 'Example', email: 'alex.example@example.invalid', phone: '+65 6000 0001' },
    street: '1 Example Street',
    zip: '000001',
  },
  {
    code: 'TEST-ACCOUNT-002',
    company: 'Sample Travel Services',
    contact: { prefix: 'Mr.', first: 'Taylor', last: 'Fiction', email: 'taylor.fiction@example.invalid', phone: '+65 6000 0003' },
    street: '2 Sample Avenue',
    zip: '000002',
  },
  {
    code: 'TEST-ACCOUNT-003',
    company: 'Fictional Executive Transport',
    contact: { prefix: 'Dr.', first: 'Casey', last: 'Placeholder', email: 'casey.placeholder@example.invalid', phone: '+65 6000 0005' },
    street: '3 Fictional Road',
    zip: '000003',
  },
] as const;

async function run() {
  const pool = await getPool();
  const target = await pool.request().query<{ database_name: string; server_name: string }>(`
    SELECT DB_NAME() AS database_name, CAST(SERVERPROPERTY('MachineName') AS NVARCHAR(128)) AS server_name
  `);
  const database = target.recordset[0]?.database_name;
  const server = target.recordset[0]?.server_name;
  if (database !== 'GBCR_Platform' || !server?.toUpperCase().startsWith('GBWH03V')) {
    throw new Error(`Refusing to seed Limousine test accounts on ${server ?? 'unknown server'}/${database ?? 'unknown database'}`);
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx).query(`
      IF COL_LENGTH('dbo.Limousine', 'account_code') IS NULL
        ALTER TABLE dbo.Limousine ADD account_code NVARCHAR(100) NULL;
    `);
    await new sql.Request(tx).query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE name = 'UX_Limousine_account_code'
          AND object_id = OBJECT_ID('dbo.Limousine')
      )
        CREATE UNIQUE INDEX UX_Limousine_account_code
          ON dbo.Limousine(account_code)
          WHERE account_code IS NOT NULL;
    `);

    for (const sample of SAMPLE_ACCOUNTS) {
      await new sql.Request(tx)
        .input('account_code', sql.NVarChar(100), sample.code)
        .input('company_name', sql.NVarChar(200), sample.company)
        .input('prefix', sql.NVarChar(10), sample.contact.prefix)
        .input('first_name', sql.NVarChar(100), sample.contact.first)
        .input('last_name', sql.NVarChar(100), sample.contact.last)
        .input('address', sql.NVarChar(500), sample.street)
        .input('postal_code', sql.NVarChar(30), sample.zip)
        .input('email', sql.NVarChar(255), sample.contact.email)
        .input('phone', sql.NVarChar(30), sample.contact.phone)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM dbo.Limousine WHERE account_code = @account_code)
          BEGIN
            INSERT INTO dbo.Limousine
              (account_code, prefix, first_name, last_name, company_name, address, postal_code,
               country, office_phone, cellular_phone, account_email, billing_term)
            VALUES
              (@account_code, @prefix, @first_name, @last_name, @company_name, @address, @postal_code,
               N'Singapore', @phone, @phone, @email, 0);
          END
          ELSE
          BEGIN
            UPDATE dbo.Limousine
            SET company_name = @company_name
            WHERE account_code = @account_code;
          END
        `);

      await new sql.Request(tx)
        .input('account_code', sql.NVarChar(100), sample.code)
        .query(`
          DELETE pic
          FROM dbo.LimousinePIC AS pic
          INNER JOIN dbo.Limousine AS account ON account.id = pic.account_id
          WHERE account.account_code = @account_code;
        `);
    }

    const result = await new sql.Request(tx).query<{ account_code: string; company_name: string; contact_count: number }>(`
      SELECT account.account_code, account.company_name, 1 + (
        SELECT COUNT(*) FROM dbo.LimousinePIC AS pic WHERE pic.account_id = account.id
      ) AS contact_count
      FROM dbo.Limousine AS account
      WHERE account.account_code IN ('TEST-ACCOUNT-001', 'TEST-ACCOUNT-002', 'TEST-ACCOUNT-003')
      ORDER BY account.account_code
    `);

    if (result.recordset.length !== SAMPLE_ACCOUNTS.length || result.recordset.some((account) => account.contact_count !== 1)) {
      throw new Error(`Expected ${SAMPLE_ACCOUNTS.length} sample accounts with exactly one contact each, found ${result.recordset.length}`);
    }

    if (APPLY) {
      await tx.commit();
      console.log(`Applied: ${result.recordset.length} fictional accounts with one contact each are available.`);
    } else {
      await tx.rollback();
      console.log(`Dry run: verified ${result.recordset.length} fixture accounts in a transaction; rolled back. Re-run with --apply to persist changes.`);
    }
    for (const account of result.recordset) {
      console.log(`  ${account.company_name} (${account.account_code}): ${account.contact_count} contact`);
    }
  } catch (error) {
    await tx.rollback().catch(() => undefined);
    throw error;
  } finally {
    await pool.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
