/**
 * Tagged photo categories on detailing jobs, stored as a JSON object in
 * fc_detailing_jobs.checklist_photos: `{"front":[urls],"back":[urls],"obu":[urls],"replacement":[urls]}`.
 *
 *  - Vehicle Checklist condition slots (Front / Back / Dashboard) — the
 *    customer's vehicle, one slot each.
 *  - `replacement` — shots of the replacement vehicle handed over, kept apart
 *    from the customer's-vehicle photos (which are the untagged visit photos).
 *
 * Client-safe module: pure types + parsers, no DB imports.
 */

export const CHECKLIST_CATEGORIES = ['front', 'back', 'obu', 'replacement'] as const;
export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number];

/**
 * The condition-slot subset ("Vehicle Checklist"). Retired from the mobile
 * form 2026-11-23 — no new photos are taken into these slots, but rows that
 * already hold them are still read, shown and captioned.
 */
export const CONDITION_SLOTS = ['front', 'back', 'obu'] as const satisfies readonly ChecklistCategory[];

export type ChecklistPhotos = Record<ChecklistCategory, string[]>;

/**
 * Where a job photo belongs in the form: `visit` = the untagged photos of the
 * caller's visit ("Customer's Vehicle"), else one of the tagged groups. Sent
 * with each upload as `photoGroup`, so the server can attach a photo that
 * uploads late from the phone's queue (src/app/api/mobile/photos/jobAttach.ts).
 */
export const JOB_PHOTO_GROUPS = ['visit', ...CHECKLIST_CATEGORIES] as const;
export type JobPhotoGroup = (typeof JOB_PHOTO_GROUPS)[number];

export const CHECKLIST_LABELS: Record<ChecklistCategory, string> = {
  front: 'Front',
  back: 'Back',
  obu: 'Dashboard', // storage key kept as `obu` for existing rows
  replacement: 'Replacement Vehicle',
};

export const EMPTY_CHECKLIST: ChecklistPhotos = { front: [], back: [], obu: [], replacement: [] };

/** Per-category photo cap — keeps the checklist JSON bounded. */
export const MAX_CHECKLIST_PHOTOS = 10;

/**
 * Parse a checklist_photos JSON column value (or an already-parsed object)
 * into a full ChecklistPhotos. Defensive: bad JSON / wrong shapes → empty
 * arrays for every category.
 */
export function parseChecklistPhotos(raw: unknown): ChecklistPhotos {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.trim() === '') return { ...EMPTY_CHECKLIST };
    try {
      value = JSON.parse(raw);
    } catch {
      return { ...EMPTY_CHECKLIST };
    }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ...EMPTY_CHECKLIST };
  }
  const rec = value as Record<string, unknown>;
  const out = { ...EMPTY_CHECKLIST };
  for (const cat of CHECKLIST_CATEGORIES) {
    const arr = rec[cat];
    out[cat] = Array.isArray(arr)
      ? arr.filter((u): u is string => typeof u === 'string')
      : [];
  }
  return out;
}

/** True when no category has any photos. */
export function checklistIsEmpty(cl: ChecklistPhotos): boolean {
  return CHECKLIST_CATEGORIES.every((cat) => cl[cat].length === 0);
}

/**
 * Flat list of every checklist URL (Front / Back / Dashboard / Replacement).
 * Used when mirroring checklist shots into job-level `photo_urls` so the web
 * Attachment grid stays one source of truth — do not omit `replacement`.
 */
export function flattenChecklistPhotoUrls(
  cl: Partial<Record<ChecklistCategory, string[]>> | null | undefined,
): string[] {
  if (!cl) return [];
  return CHECKLIST_CATEGORIES.flatMap((cat) => cl[cat] ?? []);
}

/**
 * url → "Checklist · Front" style caption labels, for merging over the
 * per-visit caption map in the web attachment grids.
 */
export function checklistCaptionLabels(cl: ChecklistPhotos): Record<string, string> {
  const out: Record<string, string> = {};
  for (const cat of CHECKLIST_CATEGORIES) {
    const label = cat === 'replacement' ? CHECKLIST_LABELS[cat] : `Checklist · ${CHECKLIST_LABELS[cat]}`;
    for (const url of cl[cat]) out[url] = label;
  }
  return out;
}
