/**
 * Seed a super_admin user into the FleetOps database.
 *
 * Usage:
 *   npx tsx scripts/seed-user.ts
 *
 * Requires DB_SERVER, DB_NAME, DB_USER, DB_PASSWORD in .env.local
 */

import { config as loadEnv } from 'dotenv';
import sql from 'mssql';
import bcrypt from 'bcryptjs';

loadEnv({ path: '.env.local' });

const SEED_EMAIL = 'admin@fleetops.local';
const SEED_PASSWORD = 'FleetOps2026!';
const SEED_NAME = 'System Admin';
const SEED_ROLE = 'super_admin';

async function main() {
  const config: sql.config = {
    server: process.env.DB_SERVER || '',
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '1433'),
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
    // Check if user already exists
    const existing = await pool
      .request()
      .input('email', sql.VarChar(255), SEED_EMAIL)
      .query('SELECT id FROM users WHERE email = @email');

    if (existing.recordset.length > 0) {
      console.log(`User ${SEED_EMAIL} already exists (id=${existing.recordset[0].id}). Skipping.`);
      return;
    }

    const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);

    await pool
      .request()
      .input('email', sql.NVarChar(255), SEED_EMAIL)
      .input('full_name', sql.NVarChar(255), SEED_NAME)
      .input('role', sql.NVarChar(50), SEED_ROLE)
      .input('password_hash', sql.NVarChar(255), passwordHash)
      .input('status', sql.NVarChar(32), 'active')
      .input('must_change_password', sql.Bit, 1)
      .query(
        `INSERT INTO users (email, full_name, role, password_hash, status, must_change_password, created_at, updated_at)
         VALUES (@email, @full_name, @role, @password_hash, @status, @must_change_password, GETDATE(), GETDATE())`,
      );

    console.log(`Seeded user: ${SEED_EMAIL} (${SEED_ROLE})`);
    console.log(`Default password: ${SEED_PASSWORD}`);
    console.log('User will be prompted to change password on first login.');
  } finally {
    await pool.close();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
