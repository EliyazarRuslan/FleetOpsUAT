/** Stable in-page anchor id, e.g. guideAnchor('how', 'How do I sign in?') → 'how-how-do-i-sign-in'. */
export function guideAnchor(prefix: string, text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `${prefix}-${slug || 'section'}`;
}

/**
 * Text-derived anchors for a list, unique within it: a repeat gets -2, -3…
 * Pass a page-level prefix when several lists share one page (print).
 */
export function uniqueAnchors(prefix: string, texts: readonly string[]): string[] {
  const base = texts.map((t) => guideAnchor(prefix, t));
  return base.map((id, i) => {
    const seen = base.slice(0, i).filter((b) => b === id).length;
    return seen === 0 ? id : `${id}-${seen + 1}`;
  });
}

/** Scope for marker/step ids: the shot id, plus a page prefix when one page shows many guides. */
export const shotScope = (shotId: string, idPrefix = '') => `${idPrefix}${shotId}`;

/** Id of the step a screenshot marker points at; the marker scrolls to it. */
export function markStepId(scope: string, mark: number): string {
  return `step-${scope}-${mark}`;
}

/** Id of a step's text, which describes its marker. */
export function markStepTextId(scope: string, mark: number): string {
  return `step-${scope}-${mark}-text`;
}

/** Id of a marker button on a screenshot; a step scrolls to it. */
export function markButtonId(scope: string, mark: number): string {
  return `mark-${scope}-${mark}`;
}

/** Scrolls an element into view, without smooth motion when the reader asked for less. */
export function scrollToId(id: string, block: ScrollLogicalPosition = 'center'): void {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block });
}

/** Content-derived React keys for a list, unique within it (a repeat gets -2, -3…). */
export const listKeys = (texts: readonly string[]): string[] => uniqueAnchors('k', texts);

/** Section anchors for a list of tours, deduped within the page. */
export const tourIds = (tours: readonly { heading: string }[], idPrefix = ''): string[] =>
  uniqueAnchors(`${idPrefix}tour`, tours.map((t) => t.heading));
