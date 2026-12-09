import type { LimousineSubcon } from '@/lib/limousineSubconRates';

/** Subcons whose name contains the typed text (all of them when blank). */
export function filterSubcons(subcons: readonly LimousineSubcon[], text: string): LimousineSubcon[] {
  const query = text.trim().toLowerCase();
  return query ? subcons.filter((subcon) => subcon.name.toLowerCase().includes(query)) : [...subcons];
}

/** What a key press does in the picker: move the highlight (wrapping), choose
 *  the highlighted subcon, close, or nothing. */
export type SubconPickerKeyAction =
  | { kind: 'move'; index: number }
  | { kind: 'choose' }
  | { kind: 'close' }
  | null;

export function subconPickerKeyAction(key: string, open: boolean, activeIndex: number, count: number): SubconPickerKeyAction {
  const span = Math.max(count, 1);
  if (key === 'ArrowDown') return { kind: 'move', index: (activeIndex + 1) % span };
  if (key === 'ArrowUp') return { kind: 'move', index: (activeIndex - 1 + count) % span };
  if (key === 'Enter' && open) return { kind: 'choose' };
  if (key === 'Escape') return { kind: 'close' };
  return null;
}

/** The box's text: a compact closed box shows the picked subcon. */
export function subconPickerValue(compact: boolean, open: boolean, selected: LimousineSubcon | null, text: string): string {
  return compact && !open ? selected?.name ?? text : text;
}

export function subconPickerPlaceholder(compact: boolean, selected: LimousineSubcon | null): string {
  if (compact || !selected) return 'Search subcons';
  return `${selected.name} — search to switch`;
}
