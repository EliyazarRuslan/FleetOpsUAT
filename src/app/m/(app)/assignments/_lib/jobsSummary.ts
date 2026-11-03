/**
 * Compact Jobs summary — active work, visits finished TODAY (explicit
 * period), and the phone's send queue only when something is waiting/failed. Pure; never shows a number it does
 * not actually have (unknown → a prompt instead of "—" or "0").
 */
import { showsOnAssignmentsTab } from '@/lib/mobile/assignmentVisibility';
import type { StatusWord, StatusTone } from '@/lib/mobile/statusLanguage';
import type { AssignmentCard } from '@/lib/mobile/types';

const TZ = 'Asia/Singapore';

function sgDay(t: number | string): string {
  return new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
}

/** Visible active jobs, or null while the list has not loaded. */
export function countActive(cards: readonly AssignmentCard[] | undefined): number | null {
  return cards ? cards.filter(showsOnAssignmentsTab).length : null;
}

/** Visits completed today (Singapore day), or null when history is not loaded. */
export function countDoneToday(cards: readonly AssignmentCard[] | undefined, now: number = Date.now()): number | null {
  if (!cards) return null;
  const today = sgDay(now);
  return cards.filter((c) => {
    if (c.type !== 'DETAILING' || !c.completedAt) return false;
    const t = Date.parse(c.completedAt);
    return Number.isFinite(t) && sgDay(t) === today;
  }).length;
}

export type SummaryTarget = 'active' | 'completed' | 'sync';

export interface SummaryItem {
  target: SummaryTarget;
  /** Bold figure; '' when unknown (the label then explains what to do). */
  value: string;
  label: string;
  tone: StatusTone;
}

/** The queue cell only earns space when something is waiting or failed —
 *  "All sent" / "Offline" already live in the header sync pill. */
function queueNeedsAttention(queue: StatusWord): boolean {
  return queue.tone === 'warning' || queue.tone === 'danger';
}

export function summaryItems(input: {
  active: number | null;
  doneToday: number | null;
  queue: StatusWord;
}): SummaryItem[] {
  const { active, doneToday, queue } = input;
  const activeItem: SummaryItem =
    active == null
      ? { target: 'active', value: '', label: 'Checking jobs…', tone: 'neutral' }
      : { target: 'active', value: String(active), label: active === 1 ? 'active job' : 'active jobs', tone: 'neutral' };
  // No number before history loads — a link instead of a misleading "0".
  const doneItem: SummaryItem =
    doneToday == null
      ? { target: 'completed', value: '', label: 'Finished visits', tone: 'neutral' }
      : {
          target: 'completed',
          value: String(doneToday),
          label: 'finished today',
          tone: doneToday > 0 ? 'success' : 'neutral',
        };
  const queueItem: SummaryItem = { target: 'sync', value: '', label: queue.label, tone: queue.tone };
  return queueNeedsAttention(queue) ? [activeItem, doneItem, queueItem] : [activeItem, doneItem];
}
