import { POOL_STATUS_OPTIONS, STATUS_OPTIONS, UNCATEGORISED, statusDisplay, statusKey } from './statusVocabulary';

export const CATEGORY_NAME_MAX = 60;

const STATUS_KEYS = new Set([...STATUS_OPTIONS, ...POOL_STATUS_OPTIONS].map(statusKey));

/**
 * Why a new category name can't be used, or null when it can. Besides the
 * API's own rules (required, ≤ 60, unique per scope) a category may not be
 * named like a status — a band called "Available" reads as a status.
 */
export function categoryNameError(raw: string, existing: readonly string[]): string | null {
  const name = raw.trim();
  if (!name) return 'Enter a category name';
  if (name.length > CATEGORY_NAME_MAX) return `Use ${CATEGORY_NAME_MAX} characters or fewer`;
  const lower = name.toLowerCase();
  if (lower === UNCATEGORISED.toLowerCase()) return `“${UNCATEGORISED}” is reserved for vehicles without a category`;
  const clash = existing.find((n) => n.trim().toLowerCase() === lower);
  if (clash) return `“${clash}” already exists`;
  if (STATUS_KEYS.has(statusKey(name))) {
    return `“${statusDisplay(name)}” is a status — pick a name that can’t be mistaken for one`;
  }
  return null;
}
