/**
 * One-off, idempotent data migration: give existing Limousine job codes the
 * "L" prefix (Chauffeur codes start with "C") — "Job code: 02102601" →
 * "Job code: L02102601" in bookings.notes. Only that header line changes;
 * rows that already have the L (or no job code) are left alone.
 *
 * Dry run (lists the changes, writes nothing):
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/prefix-limousine-job-codes.ts
 * Apply:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/prefix-limousine-job-codes.ts --apply
 */
import sql from 'mssql';

const APPLY = process.argv.includes('--apply');
const UNPREFIXED_LINE = /^Job code: (\d{8,9})$/m;

function parseUrl(url: string): sql.config {
  const match = url.match(/^sqlserver:\/\/([^:]+):([^@]+)@([^:]+):(\d+);(.+)$/);
  if (!match) throw new Error('Bad DATABASE_URL');
  const [, user, password, server, port, paramsText] = match;
  const params = Object.fromEntries(paramsText.split(';').filter(Boolean).map((entry) => {
    const index = entry.indexOf('=');
    return [entry.slice(0, index).trim(), entry.slice(index + 1).trim()];
  }));
  return {
    server,
    port: Number(port),
    database: params.database,
    user,
    password,
    options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true' },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const found = await new sql.Request(tx).query<{ id: string; notes: string }>(
      "SELECT id, notes FROM bookings WITH (UPDLOCK) WHERE notes LIKE '%Job code: [0-9]%'",
    );
    const changes = found.recordset.flatMap((r) => {
      const m = UNPREFIXED_LINE.exec(r.notes);
      return m ? [{ id: r.id, from: m[1], notes: r.notes.replace(UNPREFIXED_LINE, `Job code: L${m[1]}`) }] : [];
    });
    for (const c of changes) console.log(`  ${c.from}  →  L${c.from}   (${c.id})`);
    if (!APPLY) {
      await tx.rollback();
      console.log(`Dry run: ${changes.length} job code(s) would get the L prefix. Re-run with --apply to write them.`);
    } else {
      for (const c of changes) {
        await new sql.Request(tx).input('id', sql.UniqueIdentifier, c.id).input('notes', sql.NVarChar(sql.MAX), c.notes)
          .query('UPDATE bookings SET notes = @notes, updated_at = GETDATE() WHERE id = @id');
      }
      await tx.commit();
      console.log(`Applied: ${changes.length} job code(s) now start with L.`);
    }
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
  await pool.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
