/**
 * "Open this form section" requests — lets a jump link or a summary card's
 * Edit button open a collapsed `FormSection` and bring it into view without
 * the caller holding the section's open state.
 */

export const SECTION_OPEN_EVENT = 'mobile:form-section-open';

export interface SectionOpenDetail {
  id: string;
}

/** Ask the section with this id to open, then scroll its header into view. */
export function requestSectionOpen(id: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<SectionOpenDetail>(SECTION_OPEN_EVENT, { detail: { id } }));
  // Optional call: some embedded webviews (and jsdom) lack scrollIntoView.
  document.getElementById(id)?.scrollIntoView?.({ block: 'start' });
}

/** The section id a URL hash points at ("#sec-notes" → "sec-notes"), or null. */
export function sectionIdFromHash(hash: string): string | null {
  const id = hash.startsWith('#') ? hash.slice(1) : hash;
  return id ? decodeURIComponent(id) : null;
}
