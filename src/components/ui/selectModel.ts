/** Pure helpers behind `Select` (menu sizing, few-option hiding). */

export interface SelectOptionLike {
  value: string;
  label: string;
  count?: number;
}

/** Options that are a real choice — the '' "All …" reset row does not count. */
export function realOptionCount(options: readonly SelectOptionLike[]): number {
  return options.filter((o) => o.value !== '').length;
}

/**
 * A filter with fewer than `min` real choices has nothing to filter. Never
 * hide/disable while a value is set, or the user could not clear it.
 */
export function tooFewOptions(options: readonly SelectOptionLike[], min: number | undefined, value: string): boolean {
  if (!min || value !== '') return false;
  return realOptionCount(options) < min;
}

export interface MenuGeometry {
  top: number;
  left: number;
  minWidth: number;
  maxWidth: number;
  up: boolean;
}

const MARGIN = 8;
const MENU_MAX_WIDTH = 384;

/**
 * Menu box under (or above) the trigger. It is at least as wide as the
 * trigger and may grow to fit long labels, up to 24rem or the viewport edge.
 */
export function menuGeometry(
  rect: Pick<DOMRect, 'top' | 'bottom' | 'left' | 'width'>,
  viewport: { width: number; height: number },
  wantedHeight: number,
): MenuGeometry {
  const spaceBelow = viewport.height - rect.bottom;
  const up = spaceBelow < wantedHeight && rect.top > spaceBelow;
  const maxWidth = Math.max(rect.width, Math.min(MENU_MAX_WIDTH, viewport.width - 2 * MARGIN));
  const left = Math.max(MARGIN, Math.min(rect.left, viewport.width - maxWidth - MARGIN));
  return { top: up ? rect.top - 6 : rect.bottom + 6, left, minWidth: rect.width, maxWidth, up };
}
