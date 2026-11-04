/**
 * Tables the assistant's generic DB tools (list_tables / describe_table /
 * query_database) must never touch: credential, token and AI-key tables.
 *
 * The set is a static list plus a per-process cached lookup of every table
 * with a password/token/hash/secret/ciphertext/PIN-like column. If the lookup
 * fails, the static list is used (fail-closed for the known tables).
 *
 * The fixed fast-path tools in chatTools.ts query their own tables directly
 * and none of them read these tables.
 */
import { getReadPool } from '@/lib/db';

export const STATIC_SENSITIVE_TABLES = [
  'users',
  'mobile_users',
  'mobile_devices',
  'fc_runner_tokens',
  'fc_runner_token_events',
  'fc_runner_submissions',
  'fc_breakdown_submissions',
  'fc_ai_providers',
  'fc_ai_provider_assignments',
  'fc_ai_settings_meta',
] as const;

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_NAME = 128;

// `pin` is matched as a token (pin, pin_x, x_pin, *pin_hash*) rather than
// '%pin%', which would also catch shipping/mapping/opinion columns and deny
// core operational tables.
const LOOKUP_SQL = `
  SELECT DISTINCT TABLE_NAME FROM INFORMATION_SCHEMA.COLUMNS
  WHERE COLUMN_NAME LIKE '%password%' OR COLUMN_NAME LIKE '%token%' OR COLUMN_NAME LIKE '%hash%'
     OR COLUMN_NAME LIKE '%secret%' OR COLUMN_NAME LIKE '%ciphertext%'
     OR COLUMN_NAME = 'pin' OR COLUMN_NAME LIKE 'pin[_]%' OR COLUMN_NAME LIKE '%[_]pin' OR COLUMN_NAME LIKE '%[_]pin[_]%'`;

interface Cache {
  tables: Set<string> | null;
  loadedAt: number;
  inflight: Promise<Set<string>> | null;
  /** Last successful lookup result; kept across failed refreshes. */
  lastGood: Set<string> | null;
}

const cache: Cache = { tables: null, loadedAt: 0, inflight: null, lastGood: null };

/** Test seam: forget the cached lookup. */
export function resetSensitiveTableCache(): void {
  cache.tables = null;
  cache.loadedAt = 0;
  cache.inflight = null;
  cache.lastGood = null;
}

function staticSet(): Set<string> {
  return new Set<string>(STATIC_SENSITIVE_TABLES);
}

async function load(): Promise<Set<string>> {
  try {
    const pool = await getReadPool();
    const r = await pool.request().query(LOOKUP_SQL);
    const set = staticSet();
    for (const row of (r.recordset ?? []) as { TABLE_NAME?: unknown }[]) {
      // Odd names (spaces, hyphens, dots) are kept too; findSensitiveTable escapes them.
      const name = typeof row.TABLE_NAME === 'string' ? row.TABLE_NAME.trim().toLowerCase() : '';
      if (name && name.length <= MAX_NAME) set.add(name);
    }
    cache.tables = set;
    cache.loadedAt = Date.now();
    cache.lastGood = set;
    return set;
  } catch (err) {
    // Not cached: the next call retries. Learned tables stay denied until a refresh succeeds.
    console.warn('[chat tool] sensitive-table lookup failed; using the static list plus the last good lookup:', err instanceof Error ? err.message : String(err));
    return new Set<string>([...staticSet(), ...(cache.lastGood ?? [])]);
  }
}

export async function sensitiveTables(): Promise<Set<string>> {
  if (cache.tables && Date.now() - cache.loadedAt < CACHE_TTL_MS) return cache.tables;
  if (!cache.inflight) {
    cache.inflight = load().finally(() => {
      cache.inflight = null;
    });
  }
  return cache.inflight;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** First denied table named in `text` (case-insensitive, identifier-boundary match), or null. */
export function findSensitiveTable(text: string, tables: Set<string>): string | null {
  if (tables.size === 0) return null;
  const names = [...tables].map(escapeRe).join('|');
  const m = new RegExp(`(?<![A-Za-z0-9_])(${names})(?![A-Za-z0-9_])`, 'i').exec(text);
  return m ? m[1] : null;
}
