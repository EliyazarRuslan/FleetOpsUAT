/**
 * Seed a default mobile user into the FleetOps database.
 *
 * Usage:
 *   npx tsx scripts/seed-mobile-user.ts
 *
 * Requires DB_SERVER, DB_NAME, DB_USER, DB_PASSWORD in .env.local.
 *
 * Matches the web auth hash convention (bcryptjs with 12 rounds) — see
 * src/lib/auth.ts.
 */

import { config as loadEnv } from 'dotenv';
import sql from 'mssql';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

loadEnv({ path: '.env.local' });

const SEED_EMAIL = 'driver1@goldbell.local';
const SEED_PASSWORD = 'ChangeMe123!';
const SEED_NAME = 'Driver One';
const SEED_ROLE = 'FIELD_OFFICER';

function makeId(): string {
  // Prisma uses cuid() by default; for a one-shot seed a short random hex id
  // is sufficient and keeps us free of the @prisma/client dep here.
  return `mu_${randomBytes(12).toString('hex')}`;
}

async function main(): Promise<void> {
  const config: sql.config = {
    server: process.env.DB_SERVER || '',
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '1433', 10),
    options: {
      encrypt: false,
      trustServerCertificate: true,
    },
  };

  if (!config.server || !config.password) {
    console.error('Missing DB_SERVER or DB_PASSWORD in environment');
    process.exit(1);
  }

  const pool = await sql.connect(config);

  try {
    const existing = await pool
      .request()
      .input('email', sql.NVarChar(255), SEED_EMAIL)
      .query('SELECT id FROM mobile_users WHERE email = @email');

    if (existing.recordset.length > 0) {
      console.log(
        `Mobile user ${SEED_EMAIL} already exists (id=${existing.recordset[0].id}). Skipping.`,
      );
      return;
    }

    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
    const id = makeId();

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('email', sql.NVarChar(255), SEED_EMAIL)
      .input('password_hash', sql.NVarChar(255), passwordHash)
      .input('full_name', sql.NVarChar(255), SEED_NAME)
      .input('role', sql.NVarChar(50), SEED_ROLE)
      .input('active', sql.Bit, 1).query(`
        INSERT INTO mobile_users
          (id, email, password_hash, full_name, role, active, created_at, updated_at)
        VALUES
          (@id, @email, @password_hash, @full_name, @role, @active, GETDATE(), GETDATE())
      `);

    console.log(`Seeded mobile user: ${SEED_EMAIL} (${SEED_ROLE})`);
    console.log(`Default password: ${SEED_PASSWORD}`);
  } finally {
    await pool.close();
  }
}

main().catch((err) => {
  console.error('Mobile user seed failed:', err);
  process.exit(1);
});
