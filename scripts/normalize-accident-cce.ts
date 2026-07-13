/**
 * One-off (re-runnable) data fix: map fc_accident_cases.cce free-text values
 * to the canonical fc_cce_users roster spellings (ALICE → ALICEHUNGYN,
 * MD → MDSUHAIMI, ...). Values with no unique roster match (LIMO, LUCIA,
 * JACKSON) are left verbatim — no guessing on ambiguity.
 *
 * Run: DOTENV_CONFIG_PATH=.env.local npx tsx -r dotenv/config scripts/normalize-accident-cce.ts
 */
import sql from 'mssql';
import { buildNameNormalizer } from '../src/server/imports/nameNormalization';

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
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

/** Short forms like "MD" sit below the normalizer's 3-char prefix rule — accept a unique roster prefix match. */
function uniquePrefixMatch(raw: string, roster: string[]): string | null {
  const token = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (token.length < 2) return null;
  const hits = roster.filter((r) => r.toUpperCase().replace(/[^A-Z0-9]/g, '').startsWith(token));
  return hits.length === 1 ? hits[0] : null;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  const rosterRes = await pool.request().query('SELECT cce FROM fc_cce_users WHERE active = 1');
  const roster = (rosterRes.recordset as Array<{ cce: string | null }>)
    .map((r) => String(r.cce ?? ''))
    .filter(Boolean);
  const normalize = buildNameNormalizer(roster);

  const distinct = await pool.request()
    .query("SELECT DISTINCT cce FROM fc_accident_cases WHERE cce IS NOT NULL AND cce <> ''");

  let updated = 0;
  for (const row of distinct.recordset as Array<{ cce: string }>) {
    const raw = row.cce;
    const canonical = (() => {
      const n = normalize(raw);
      if (n && n !== raw) return n;
      if (n && roster.includes(n)) return n;
      return uniquePrefixMatch(raw, roster);
    })();
    if (!canonical || canonical === raw) {
      console.log(`keep   ${raw}`);
      continue;
    }
    const res = await pool.request()
      .input('from', sql.NVarChar(100), raw)
      .input('to', sql.NVarChar(100), canonical)
      .query('UPDATE fc_accident_cases SET cce = @to, updated_at = GETDATE() WHERE cce = @from; SELECT @@ROWCOUNT AS n;');
    const n = (res.recordset[0] as { n: number }).n;
    updated += n;
    console.log(`map    ${raw} -> ${canonical} (${n} rows)`);
  }

  console.log(`Done: ${updated} rows updated.`);
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
