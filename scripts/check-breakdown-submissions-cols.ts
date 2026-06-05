import 'dotenv/config';
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server,
    port: Number(portStr),
    database: params.database,
    user: params.user,
    password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const cols = await pool.request().query<{
    COLUMN_NAME: string;
    DATA_TYPE: string;
    IS_NULLABLE: string;
    CHARACTER_MAXIMUM_LENGTH: number | null;
  }>(
    `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_NAME='fc_breakdown_submissions'
     ORDER BY ORDINAL_POSITION`,
  );
  for (const c of cols.recordset) {
    console.log(
      `${c.COLUMN_NAME.padEnd(28)} ${c.DATA_TYPE.padEnd(12)} ` +
      `null=${c.IS_NULLABLE.padEnd(3)} len=${c.CHARACTER_MAXIMUM_LENGTH ?? ''}`,
    );
  }
  const fks = await pool.request().query<{ name: string }>(
    `SELECT name FROM sys.foreign_keys
     WHERE parent_object_id = OBJECT_ID('fc_breakdown_submissions')
     ORDER BY name`,
  );
  console.log('\nFKs on fc_breakdown_submissions:', fks.recordset.map((r) => r.name).join(', '));
  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
