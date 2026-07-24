/* eslint-disable @typescript-eslint/no-require-imports -- operational CommonJS script (not part of the Next.js bundle) */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { ClientSecretCredential, UsernamePasswordCredential } = require('@azure/identity');
const sql = require('mssql');

async function trySql(label, token) {
  try {
    const pool = await new sql.ConnectionPool({
      server: process.env.FABRIC_SQL_ENDPOINT,
      database: process.env.FABRIC_MX_DATABASE || 'GBMXDB01V',
      authentication: { type: 'azure-active-directory-access-token', options: { token } },
      options: { encrypt: true, trustServerCertificate: false },
      connectionTimeout: 30000,
      requestTimeout: 60000,
    }).connect();
    const r = await pool.request().query(
      "SELECT COUNT(1) AS cnt FROM asset WHERE siteid = 'GBCR'",
    );
    console.log('SQL OK', label, 'GBCR assets:', r.recordset[0].cnt);
    await pool.close();
    return true;
  } catch (e) {
    console.log('SQL FAIL', label, e.message);
    return false;
  }
}

async function tryToken(label, cred, scope) {
  try {
    const t = await cred.getToken(scope);
    console.log('TOKEN OK', label, scope);
    return t.token;
  } catch (e) {
    console.log('TOKEN FAIL', label, e.message.split('\n')[0].slice(0, 180));
    return null;
  }
}

async function main() {
  const t = process.env.AZURE_AD_TENANT_ID;
  const c = process.env.AZURE_AD_CLIENT_ID;
  const s = process.env.AZURE_AD_CLIENT_SECRET;
  const u = process.env.FABRIC_USERNAME;
  const p = process.env.FABRIC_PASSWORD;

  const spCred = new ClientSecretCredential(t, c, s);
  const spTok = await tryToken('service-principal', spCred, 'https://database.windows.net/.default');
  if (spTok) await trySql('service-principal', spTok);

  const upCred = new UsernamePasswordCredential(t, c, u, p);
  const upTok = await tryToken('appadmin-password', upCred, 'https://database.windows.net/.default');
  if (upTok) await trySql('appadmin-password', upTok);
}

main();
