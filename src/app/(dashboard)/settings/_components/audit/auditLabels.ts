import { ACCESS_MODULES } from '@/lib/accessCatalog';
import { sgDateString } from '@/lib/sgTime';

/**
 * Human labels for audit rows, resolved through the access catalog so the log
 * speaks the same language as the permission screens. Anything the catalog
 * doesn't know about degrades to a humanized version of the raw key rather
 * than being hidden.
 */

const MODULE_LABEL = new Map(ACCESS_MODULES.map((m) => [m.module, m.label]));

/** `${module}::${fieldKey}` → label. Scoped first so two modules can disagree. */
const SCOPED_FIELD_LABEL = new Map(
  ACCESS_MODULES.flatMap((m) => m.fields.map((f) => [`${m.module}::${f.key}`, f.label] as const)),
);

/** Cross-module fallback — first catalog definition of a field key wins. */
const FIELD_LABEL = new Map<string, string>();
for (const m of ACCESS_MODULES) {
  for (const f of m.fields) {
    if (!FIELD_LABEL.has(f.key)) FIELD_LABEL.set(f.key, f.label);
  }
}

/** camelCase / snake_case / kebab-case → "Title Case". */
export function humanizeKey(key: string): string {
  const spaced = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim();
  if (!spaced) return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

export function moduleLabel(module: string | null): string {
  if (!module) return 'System';
  return MODULE_LABEL.get(module) ?? humanizeKey(module);
}

export function fieldLabel(module: string | null, field: string): string {
  if (module) {
    const scoped = SCOPED_FIELD_LABEL.get(`${module}::${field}`);
    if (scoped) return scoped;
  }
  return FIELD_LABEL.get(field) ?? humanizeKey(field);
}

const ACTION_TONE = {
  CREATE: 'success',
  UPDATE: 'warning',
  DELETE: 'danger',
} as const;

export type AuditActionTone = (typeof ACTION_TONE)[keyof typeof ACTION_TONE] | 'neutral';

export function actionTone(action: string): AuditActionTone {
  return ACTION_TONE[action as keyof typeof ACTION_TONE] ?? 'neutral';
}

/** Exact wall-clock time, en-SG. Formatted client-side from a server ISO string. */
export function formatTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '—';
  return at.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Singapore' });
}

/**
 * Day heading for the separator rows: "Today" / "Yesterday" / "28 Jul 2026".
 * `now` is injectable so the helper stays pure and testable.
 */
export function formatDayHeading(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Unknown date';
  const days = daysBetween(at, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return at.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

/**
 * Calendar-day key used to break the event list into day sections.
 * Singapore days, so a section never disagrees with the SGT times inside it.
 */
export function dayKey(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'invalid';
  return sgDateString(at);
}

function daysBetween(a: Date, b: Date): number {
  const startA = Date.parse(`${sgDateString(a)}T00:00:00Z`);
  const startB = Date.parse(`${sgDateString(b)}T00:00:00Z`);
  return Math.round((startB - startA) / 86_400_000);
}

/** Trim a cuid to a glanceable stub. Full value stays available for copy. */
export function shortRecordId(recordId: string | null): string {
  if (!recordId) return '—';
  return recordId.length > 12 ? `${recordId.slice(0, 6)}…${recordId.slice(-4)}` : recordId;
}
