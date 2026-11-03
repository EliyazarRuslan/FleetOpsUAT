import { jobMatchesNeedsYou, type NeedsYouCategory } from '@/components/command-center/needsYou';

/**
 * KPI tile filter for the Command Center table view. A selected tile narrows
 * the board to its section(s); "Total jobs" (or a second click) clears it.
 * Lives in the URL as `?kpi=` so the filtered view can be shared.
 */

/** Tiles that aren't a timed slot. `total` is not a focus — it clears. */
const FIXED_FOCUS = ['ready-return', 'waitlist', 'open-rental', 'breakdown'] as const;

export type KpiFocus = string;

/** Board sections a focus can show: a timed slot key or one of these. */
export type KpiSection = 'ready-return' | 'backlog' | 'breakdown' | (string & {});

const FOCUS_SECTION: Record<string, KpiSection> = {
  'ready-return': 'ready-return',
  waitlist: 'backlog',
  'open-rental': 'backlog',
  breakdown: 'breakdown',
};

export function parseKpiFocus(raw: string | null | undefined, slotKeys: readonly string[]): KpiFocus | null {
  if (!raw) return null;
  if ((FIXED_FOCUS as readonly string[]).includes(raw) || slotKeys.includes(raw)) return raw;
  return null;
}

export function toggleKpiFocus(current: KpiFocus | null, clicked: string): KpiFocus | null {
  if (clicked === 'total' || current === clicked) return null;
  return clicked;
}

export function kpiSectionVisible(focus: KpiFocus | null, section: KpiSection): boolean {
  if (!focus) return true;
  return (FOCUS_SECTION[focus] ?? focus) === section;
}

type NeedsYouRow = Parameters<typeof jobMatchesNeedsYou>[0];

/** With a Needs-you chip active, only the rows it counts stay on the board. */
export function filterNeedsYouRows<T extends NeedsYouRow>(rows: readonly T[], slotKey: string, filter: NeedsYouCategory | null): T[] {
  if (!filter) return [...rows];
  return rows.filter((r) => jobMatchesNeedsYou(r, slotKey, filter));
}
