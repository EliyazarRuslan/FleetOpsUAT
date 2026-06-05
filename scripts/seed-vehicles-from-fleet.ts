/**
 * Seed `vehicles` master from fc_fleet_listing (vehicles was wiped; fabric sync
 * upserts by vehicle_number so this reconciles cleanly on next sync). Additive.
 * Run: tsx -r dotenv/config scripts/seed-vehicles-from-fleet.ts [--apply]
 */
import sql from 'mssql';
function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/)!;
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0,i).trim(), kv.slice(i+1).trim()]; }));
  return { server, port: Number(portStr), database: params.database, user: params.user, password: params.password, options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true }, requestTimeout: 120_000 } as sql.config;
}
async function run() {
  const apply = process.argv.includes('--apply');
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const before = (await pool.request().query(`SELECT COUNT(*) n FROM vehicles`)).recordset[0].n;
  const cand = (await pool.request().query(`SELECT COUNT(*) n FROM fc_fleet_listing f WHERE NOT EXISTS (SELECT 1 FROM vehicles v WHERE v.vehicle_number=f.vehicle_no)`)).recordset[0].n;
  console.log(`vehicles before: ${before} | fleet rows to seed: ${cand}`);
  if (!apply) { console.log('DRY RUN — add --apply'); await pool.close(); return; }
  const r = await pool.request().query(`
    INSERT INTO vehicles (id, vehicle_number, model, vehicle_type, customer_name, cce_owner, backup_owner, fleet_source, updated_at)
    SELECT LOWER(CONVERT(varchar(36), NEWID())), f.vehicle_no, COALESCE(NULLIF(LTRIM(RTRIM(f.model)),''),'UNKNOWN'),
           f.vehicle_type, f.customer_name, f.cce_customer, f.backup_cce, 'fleet_listing', GETDATE()
    FROM fc_fleet_listing f
    WHERE NOT EXISTS (SELECT 1 FROM vehicles v WHERE v.vehicle_number = f.vehicle_no)`);
  console.log(`inserted: ${r.rowsAffected[0]} | vehicles after: ${(await pool.request().query(`SELECT COUNT(*) n FROM vehicles`)).recordset[0].n}`);
  await pool.close();
}
run().catch((e)=>{console.error(e);process.exit(1);});
