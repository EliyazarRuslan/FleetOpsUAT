/**
 * One-time migration: split fc_lta_inspections.remarks "<date> | <text>" into
 * the dedicated inspection_open_date (datetime2) column + cleaned remarks.
 *
 * Also clones role permissions from lta::remarks → lta::inspectionOpenDate so
 * the new editable date column respects the same access as before.
 *
 * Idempotent: only touches rows where inspection_open_date IS NULL and remarks
 * begins with a parseable date. Run: tsx -r dotenv/config scripts/migrate-lta-split-opendate.ts
 */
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
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

/** "13 Mar 2026" → "2026-03-13" (date-only, no TZ shift). Returns null if unparseable. */
function toISODate(raw: string): string | null {
  const d = new Date(raw.trim());
  if (isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  // 1) Backfill open date + clean remarks
  const rows = await pool.request().query(
    `SELECT id, remarks FROM fc_lta_inspections
     WHERE inspection_open_date IS NULL AND remarks IS NOT NULL AND LEN(remarks) > 0`,
  );

  let updated = 0;
  let skipped = 0;
  for (const r of rows.recordset as { id: string; remarks: string }[]) {
    const parts = r.remarks.split('|');
    const datePart = parts[0].trim();
    const iso = toISODate(datePart);
    if (!iso) { skipped++; continue; }
    const rest = parts.slice(1).join('|').trim();
    await pool.request()
      .input('id', sql.NVarChar, r.id)
      .input('open', sql.DateTime2, new Date(`${iso}T00:00:00Z`))
      .input('rem', sql.NVarChar, rest.length ? rest : null)
      .query('UPDATE fc_lta_inspections SET inspection_open_date = @open, remarks = @rem, updated_at = GETDATE() WHERE id = @id');
    updated++;
  }
  console.log(`[backfill] updated=${updated} skipped(no leading date)=${skipped} total=${rows.recordset.length}`);

  // 2) Clone lta::remarks permissions → lta::inspectionOpenDate (skip existing)
  const perms = await pool.request().query(
    `SELECT role, can_edit FROM fc_field_permissions WHERE module = 'lta' AND field_name = 'remarks'`,
  );
  let permsAdded = 0;
  for (const p of perms.recordset as { role: string; can_edit: boolean }[]) {
    const res = await pool.request()
      .input('role', sql.NVarChar, p.role)
      .input('can', sql.Bit, p.can_edit)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_field_permissions WHERE role = @role AND module = 'lta' AND field_name = 'inspectionOpenDate')
        INSERT INTO fc_field_permissions (role, module, field_name, can_edit) VALUES (@role, 'lta', 'inspectionOpenDate', @can)`);
    if (res.rowsAffected[0] > 0) permsAdded++;
  }
  console.log(`[perms] cloned lta::remarks → lta::inspectionOpenDate, added=${permsAdded} of ${perms.recordset.length}`);

  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
