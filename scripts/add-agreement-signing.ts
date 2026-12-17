/**
 * Idempotent agreement signing migration.
 * Run: npx tsx scripts/add-agreement-signing.ts
 * SSMS: npx tsx scripts/add-agreement-signing.ts --print-tsql (no DB connection)
 */
import dotenv from 'dotenv';
import { AGREEMENT_SIGNING_DDL } from '../src/server/agreementSigning/schema';

const sessionSettings = ['SET ANSI_NULLS ON;', 'SET QUOTED_IDENTIFIER ON;'];
const label = (statement: string) => statement.replace(/\s+/g, ' ').trim().slice(0, 60);

async function main() {
  if (process.argv.includes('--print-tsql')) {
    console.log([
      '-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)',
      ':on error exit',
      ...[...sessionSettings, ...AGREEMENT_SIGNING_DDL].map((statement) => `${statement}\nGO`),
    ].join('\n'));
    return;
  }

  dotenv.config({ path: '.env.local' });
  dotenv.config({ path: '.env' });
  const { getPool } = await import('../src/lib/db');
  const pool = await getPool();
  try {
    for (const statement of AGREEMENT_SIGNING_DDL) {
      // Each request can borrow a different connection. Keep the settings in the same batch.
      await pool.request().query([...sessionSettings, statement].join('\n'));
      console.log(`✓ ${label(statement)}`);
    }
  } finally {
    await pool.close();
  }
}

main().catch((error) => {
  console.error('[agreement-signing] migration failed:', error);
  process.exitCode = 1;
});
