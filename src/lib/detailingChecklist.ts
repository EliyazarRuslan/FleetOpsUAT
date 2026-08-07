/**
 * Vehicle Checklist photo categories on detailing jobs — condition shots the
 * CCR captures per slot (Front, Back, OBU). Stored as a JSON object in
 * fc_detailing_jobs.checklist_photos: `{"front":[urls],"back":[urls],"obu":[urls]}`.
 * Client-safe module: pure types + parsers, no DB imports.
 */

export const CHECKLIST_CATEGORIES = ['front', 'back', 'obu'] as const;
export type ChecklistCategory = (typeof CHECKLIST_CATEGORIES)[number];

export type ChecklistPhotos = Record<ChecklistCategory, string[]>;

export const CHECKLIST_LABELS: Record<ChecklistCategory, string> = {
  front: 'Front',
  back: 'Back',
  obu: 'OBU',
};

export const EMPTY_CHECKLIST: ChecklistPhotos = { front: [], back: [], obu: [] };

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
 * url → "Checklist · Front" style caption labels, for merging over the
 * per-visit caption map in the web attachment grids.
 */
export function checklistCaptionLabels(cl: ChecklistPhotos): Record<string, string> {
  const out: Record<string, string> = {};
  for (const cat of CHECKLIST_CATEGORIES) {
    for (const url of cl[cat]) out[url] = `Checklist · ${CHECKLIST_LABELS[cat]}`;
  }
  return out;
}
