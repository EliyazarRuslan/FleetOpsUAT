import type { ConnectionPool } from 'mssql';

/**
 * Roster-driven name standardization for Excel imports.
 *
 * CCE sheets arrive with decorated / free-typed names ("Effendy-YJ",
 * "Rick-ST/AIG", "JacksonTayJK" vs "JACKSONTAYJK"). The system rosters —
 * fc_cce_users.cce and fc_salespersons.name — are the canonical spellings, so
 * imports map each cell to its unique roster match and otherwise leave the
 * value untouched (no guessing on ambiguity).
 */

/** Uppercase alphanumeric squash — the comparison key. */
function squash(v: string): string {
  return v.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export type NameNormalizer = (raw: string | null) => string | null;

interface BuildOptions {
  /**
   * Keep a "/suffix" from the raw value (salesman cells carry company context
   * like "ELYNNGOH/JTI"); the name part before the slash is normalized and the
   * suffix is uppercased. CCE cells drop decorations entirely.
   */
  keepSlashSuffix?: boolean;
}

/** Find the unique roster entry for a squashed token, else null. */
function matchToken(token: string, roster: Array<{ squashed: string; canonical: string }>): string | null {
  if (!token) return null;
  // 1. Exact.
  const exact = roster.filter((r) => r.squashed === token);
  if (exact.length === 1) return exact[0].canonical;
  if (exact.length > 1) return null;
  // 2. Roster entry starts with the token ("RICK" → RICKTENGLJ). Needs ≥3
  //    chars so initials don't false-match.
  if (token.length >= 3) {
    const pre = roster.filter((r) => r.squashed.startsWith(token));
    if (pre.length === 1) return pre[0].canonical;
    if (pre.length > 1) return null;
  }
  // 3. Token starts with a roster entry ("EFFENDYYJ" → EFFENDY).
  const rev = roster.filter((r) => token.startsWith(r.squashed));
  if (rev.length === 1) return rev[0].canonical;
  if (rev.length > 1) return null;
  // 4. Roster entry contains the token ("SUHAIMI" → MDSUHAIMI). ≥4 chars.
  if (token.length >= 4) {
    const inc = roster.filter((r) => r.squashed.includes(token));
    if (inc.length === 1) return inc[0].canonical;
  }
  return null;
}

export function buildNameNormalizer(canonicalNames: string[], opts: BuildOptions = {}): NameNormalizer {
  const roster = canonicalNames.flatMap((c) => {
    const squashed = squash(c);
    return squashed.length > 0 ? [{ squashed, canonical: c }] : [];
  });

  return (raw: string | null): string | null => {
    if (raw == null) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    let namePart = trimmed;
    let suffix = '';
    if (opts.keepSlashSuffix) {
      const slash = trimmed.indexOf('/');
      if (slash > 0) {
        namePart = trimmed.slice(0, slash).trim();
        suffix = '/' + trimmed.slice(slash + 1).trim().toUpperCase();
      }
    }

    // Try the whole value first, then the leading segment before decoration
    // separators ("Effendy-YJ" → "Effendy"; "Rick-ST/AIG" → "Rick").
    const tokens = [squash(namePart)];
    const firstSegment = namePart.split(/[-–/,&]/)[0]?.trim();
    if (firstSegment && firstSegment !== namePart) tokens.push(squash(firstSegment));

    for (const token of tokens) {
      const hit = matchToken(token, roster);
      if (hit) return hit + suffix;
    }
    return raw; // no unique match — keep the sheet value verbatim
  };
}

/** CCE normalizer from fc_cce_users (active codes). */
export async function loadCceNormalizer(pool: ConnectionPool): Promise<NameNormalizer> {
  const res = await pool.request().query('SELECT cce FROM fc_cce_users WHERE active = 1');
  return buildNameNormalizer(
    (res.recordset as Array<{ cce: string | null }>).flatMap((r) => (r.cce ? [String(r.cce)] : [])),
  );
}

/** Salesperson normalizer from fc_salespersons (active names, slash-suffix aware). */
export async function loadSalesmanNormalizer(pool: ConnectionPool): Promise<NameNormalizer> {
  const res = await pool.request().query('SELECT name FROM fc_salespersons WHERE active = 1');
  return buildNameNormalizer(
    (res.recordset as Array<{ name: string | null }>).flatMap((r) => (r.name ? [String(r.name)] : [])),
    { keepSlashSuffix: true },
  );
}
