/**
 * Plain class join for this folder. Deliberately NOT `cn` (tailwind-merge):
 * twMerge reads the custom `text-mobile-*` size tokens as text colours and
 * drops them when a colour class follows (`text-mobile-label text-charcoal`
 * → `text-charcoal`). Classes here never conflict, so no merge is needed.
 */
export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ');
}
