// Assigned CCR/SRT names are stored as display-name SNAPSHOTS on each job
// (workshop_scopes[].ccr, pick_up_by) at dispatch time. Renaming the person in
// Settings updates `users.full_name` / `mobile_users.full_name` but cannot
// rewrite those historical strings, so the old spelling lingers on the board.
//
// Rather than backfill every JSON blob on rename, the planner resolves names at
// READ time from the pair's stable `ccrEmail`: the row shows whatever the user
// record says today, and a future rename fixes itself. Rows dispatched before
// `ccrEmail` existed keep their snapshot — there is no key to resolve them by.
import { getReadPool } from '@/lib/db';

/** email (lowercased) → current display name. */
export type NameByEmail = Map<string, string>;

let cache: { data: NameByEmail; expires: number } | null = null;
const TTL_MS = 60_000;

/**
 * Current display names for everyone who can be assigned to a visit, keyed by
 * email. Web users win over mobile rows when both exist — Settings edits the
 * web record, which is the one an admin just changed.
 *
 * Cached for 60s: the planner polls every 15s and this map changes only when
 * an admin renames someone. Failures degrade to an empty map, which simply
 * leaves the stored snapshots showing.
 */
export async function getDisplayNamesByEmail(): Promise<NameByEmail> {
  if (cache && cache.expires > Date.now()) return cache.data;

  const map: NameByEmail = new Map();
  try {
    const pool = await getReadPool();
    const [mobile, web] = await Promise.all([
      pool.request().query('SELECT email, full_name FROM mobile_users WHERE full_name IS NOT NULL'),
      pool.request().query('SELECT email, full_name FROM users WHERE full_name IS NOT NULL'),
    ]);
    for (const rows of [mobile.recordset, web.recordset]) {
      for (const r of rows as Array<Record<string, unknown>>) {
        const email = String(r.email ?? '').trim().toLowerCase();
        const name = String(r.full_name ?? '').trim();
        if (email && name) map.set(email, name);
      }
    }
  } catch (err) {
    console.error('[displayNames] lookup failed — falling back to stored names:', err);
    return map;
  }

  cache = { data: map, expires: Date.now() + TTL_MS };
  return map;
}

/** Drop the cache so a rename shows up immediately instead of within 60s. */
export function clearDisplayNameCache(): void {
  cache = null;
}

/** Current name for an email, or the stored snapshot when unresolvable. */
export function resolveName(
  names: NameByEmail,
  email: unknown,
  stored: unknown,
): string | undefined {
  const key = String(email ?? '').trim().toLowerCase();
  const fresh = key ? names.get(key) : undefined;
  const snapshot = stored == null ? undefined : String(stored);
  return fresh ?? snapshot;
}

/**
 * Current display name for an actor stamped as an email and/or a name
 * (audit rows, job actions, moves). The email wins as the lookup key; a
 * stored value that is itself an email is looked up too. Falls back to the
 * stored value, then null.
 */
export function actorDisplayName(names: NameByEmail, email: unknown, stored: unknown): string | null {
  const key = String(email ?? '').trim() || String(stored ?? '').trim();
  const fallback = stored == null || String(stored).trim() === '' ? (email || null) : stored;
  return resolveName(names, key, fallback) ?? null;
}
