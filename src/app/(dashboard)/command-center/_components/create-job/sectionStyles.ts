/**
 * Section look of the Add/Edit job form. The dialog portals outside the page,
 * so flat CSS cannot reach it: the caller says which look it takes. Command
 * Center passes 'flat'; any other page (Recovery & Breakdown) leaves it unset
 * and keeps the card sections exactly as before.
 */
export type FormLayout = 'flat' | undefined;

// flat-allow: boxed card sections for pages not on the flat layout (Recovery & Breakdown's Add job)
const CARD_CLS = 'card p-5';
// Flat: plain utilities — a rule between sections (heading + fields), never a bordered sub-panel.
export const SECTION_CLS = 'py-5 first:pt-0 last:pb-0';
export const SECTION_TITLE_CLS = 'text-xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500';

/** Section shell, heading and field-grid offset for a layout. */
export function sectionStyles(layout: FormLayout) {
  return layout === 'flat'
    ? { section: SECTION_CLS, title: SECTION_TITLE_CLS, gridTop: 'mt-3' }
    : { section: CARD_CLS, title: 'crm-heading', gridTop: 'mt-4' };
}
