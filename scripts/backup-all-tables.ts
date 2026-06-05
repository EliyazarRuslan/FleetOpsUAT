/**
 * Full backup: dumps every base table to JSON before a destructive wipe.
 * Output: ./backups/<timestamp>/<table>.json + _manifest.json
 * Run: tsx -r dotenv/config scripts/backup-all-tables.ts
 */
import sql from 'mssql';
import * as fs from 'node:fs';
import * as path from 'node:path';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }),
  );
  return {
    server, port: Number(portStr), database: params.database, user: params.user, password: params.password,
    options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true },
    requestTimeout: 300_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const dbName = (await pool.request().query('SELECT DB_NAME() AS db')).recordset[0].db;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.resolve(process.cwd(), 'backups', `${dbName}_${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  console.log(`[backup] DB=${dbName} -> ${dir}`);

  const tables = (await pool.request().query(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME`,
  )).recordset.map((r: { TABLE_NAME: string }) => r.TABLE_NAME);

  const manifest: Record<string, number> = {};
  for (const t of tables) {
    const rows = (await pool.request().query(`SELECT * FROM [${t}]`)).recordset;
    fs.writeFileSync(path.join(dir, `${t}.json`), JSON.stringify(rows, null, 0));
    manifest[t] = rows.length;
    console.log(`  ${t.padEnd(34)} ${rows.length}`);
  }

  const total = Object.values(manifest).reduce((a, b) => a + b, 0);
  fs.writeFileSync(path.join(dir, '_manifest.json'), JSON.stringify({ db: dbName, stamp, total, tables: manifest }, null, 2));
  console.log(`[backup] done — ${tables.length} tables, ${total} rows. ${dir}`);
  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
