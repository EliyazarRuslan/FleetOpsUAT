/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const sql = require('mssql');

async function tryUser(userName) {
  const server = process.env.FABRIC_SQL_ENDPOINT;
  const database = process.env.FABRIC_MX_DATABASE || 'GBMXDB01V';
  const password = process.env.FABRIC_PASSWORD;
  const tenantId = process.env.AZURE_AD_TENANT_ID;
  const clientId = process.env.AZURE_AD_CLIENT_ID;

  try {
    const pool = await new sql.ConnectionPool({
      server,
      database,
      authentication: {
        type: 'azure-active-directory-password',
        options: { userName, password, tenantId, clientId },
      },
      options: { encrypt: true, trustServerCertificate: false },
      connectionTimeout: 30000,
      requestTimeout: 60000,
    }).connect();

    const r = await pool.request().query("SELECT COUNT(1) AS cnt FROM asset WHERE siteid = 'GBCR'");
    console.log(`OK [${userName}] GBCR assets:`, r.recordset[0].cnt);
    await pool.close();
    return true;
  } catch (e) {
    console.log(`FAIL [${userName}]`, e.message || e);
    if (e.originalError) console.log('  original:', e.originalError.message);
    if (e.code) console.log('  code:', e.code);
    return false;
  }
}

async function main() {
  const base = process.env.FABRIC_USERNAME;
  const candidates = [base];
  if (base && !base.includes('@')) {
    candidates.push(`${base}@goldbell.com.sg`);
  }

  for (const user of candidates) {
    if (await tryUser(user)) return;
  }
  process.exit(1);
}

main();
