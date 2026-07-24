/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
const sql = require('mssql');
const bcrypt = require('bcryptjs');

const EMAIL = 'admin@fleetops.local';
const NEW_PASSWORD = process.argv[2] || 'FleetOps2026!';

(async () => {
  const pool = await new sql.ConnectionPool({
    server: 'GBITR01V.goldbell.com.sg',
    port: 1433,
    user: 'ReadUser',
    password: 'G0ldBell123',
    database: 'GBCR_Platform',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();

  try {
    const hash = await bcrypt.hash(NEW_PASSWORD, 12);
    const r = await pool
      .request()
      .input('hash', sql.NVarChar(255), hash)
      .input('email', sql.NVarChar(255), EMAIL)
      .query(
        'UPDATE users SET password_hash = @hash, must_change_password = 0, status = \'active\', updated_at = GETDATE() WHERE email = @email; SELECT @@ROWCOUNT AS rows;'
      );
    console.log('Rows updated:', r.recordset[0].rows);
    console.log(`User ${EMAIL} password is now: ${NEW_PASSWORD}`);

    const verify = await bcrypt.compare(NEW_PASSWORD, hash);
    console.log('bcrypt round-trip verify:', verify);
  } catch (e) {
    console.log('ERR:', e.code || '', e.message);
  } finally {
    await pool.close();
  }
  process.exit(0);
})();
