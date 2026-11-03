/**
 * Open/closed logic for the mobile form section — pure so it is unit-tested.
 *
 * A section opens by itself when it needs input or has an error. The user
 * can still open/close any section; their choice holds only while the
 * section's status is unchanged, so a NEW error re-opens a section they
 * collapsed earlier.
 */

/** `locked` = shown for reading only (review mode, finished, or not started). */
export type SectionStatus = 'complete' | 'needs-input' | 'error' | 'optional' | 'locked';

export const SECTION_STATUS_TEXT: Readonly<Record<SectionStatus, string>> = {
  complete: 'Done',
  'needs-input': 'Needs input',
  error: 'Fix this',
  optional: 'Optional',
  locked: 'Read only',
};

export interface SectionChoice {
  open: boolean;
  /** The status the user's choice was made against. */
  status: SectionStatus;
}

export function sectionAutoOpen(status: SectionStatus, defaultOpen = false): boolean {
  return status === 'error' || status === 'needs-input' || defaultOpen;
}

export function isSectionOpen(
  status: SectionStatus,
  choice: SectionChoice | null,
  defaultOpen = false,
): boolean {
  if (choice && choice.status === status) return choice.open;
  return sectionAutoOpen(status, defaultOpen);
}

export interface RequiredGroup {
  /** Section title, e.g. "Notes". */
  title: string;
  /** Blank required fields in it. */
  count: number;
}

/**
 * "Fill the 2 required fields in Customer" / "Fill 3 required fields: 2 in
 * Job, 1 in Notes" — the concrete, non-blocking hint shown beside a submit.
 * Null when nothing is missing.
 */
export function requiredFieldsHint(groups: readonly RequiredGroup[]): string | null {
  const shown = groups.filter((g) => g.count > 0);
  const total = shown.reduce((n, g) => n + g.count, 0);
  if (total === 0) return null;
  const plural = total === 1 ? 'field' : 'fields';
  if (shown.length === 1) return `Fill the ${total} required ${plural} in ${shown[0].title}.`;
  return `Fill ${total} required ${plural}: ${shown.map((g) => `${g.count} in ${g.title}`).join(', ')}.`;
}
