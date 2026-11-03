/**
 * Pure planning + copy for the Jobs screen: which card is "Continue your
 * visit", which is "Next up", the order of the rest, search, and the honest
 * empty / error / stale wording. No hooks — unit-tested directly.
 */
import { showsOnAssignmentsTab } from '@/lib/mobile/assignmentVisibility';
import { normaliseClockTime } from '@/lib/mobile/format';
import type { AssignmentCard } from '@/lib/mobile/types';

export interface JobsPlan {
  /** A visit the caller already started — always first. */
  continueVisit: AssignmentCard | null;
  /** Earliest-scheduled job, only when there is no visit to continue. */
  nextJob: AssignmentCard | null;
  /** Every other visible job, earliest scheduled first. */
  rest: AssignmentCard[];
}

export const NEXT_JOB_REASON = 'Earliest scheduled date and time on your list. You can open any job below.';
export const CONTINUE_REASON = 'You started this visit and have not finished it yet.';
/** Show the search box once the active list is longer than this. */
export const SEARCH_THRESHOLD = 6;

/** The caller pressed Start on their current visit (server field, not a guess). */
export function isActiveVisit(card: AssignmentCard): boolean {
  return card.type === 'DETAILING' && card.visitStarted === true;
}

const UNKNOWN_KEY = '9999-12-31T99:99';

/** Sortable schedule key; unknown schedules sort last. */
export function scheduleKey(card: AssignmentCard): string {
  if (card.type === 'BREAKDOWN') return card.appointmentAt ?? card.reportedAt ?? UNKNOWN_KEY;
  const date = (card.detailDate ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return UNKNOWN_KEY;
  return `${date}T${normaliseClockTime(card.startTime) ?? '99:99'}`;
}

/** Stable earliest-first ordering (ties keep server order). */
export function sortBySchedule(cards: readonly AssignmentCard[]): AssignmentCard[] {
  return cards
    .map((card, idx) => ({ card, idx, key: scheduleKey(card) }))
    .sort((a, b) => a.key.localeCompare(b.key) || a.idx - b.idx)
    .map((x) => x.card);
}

/** Plan the active tab: continue-visit first, else next-up, then the rest. */
export function planJobs(cards: readonly AssignmentCard[]): JobsPlan {
  const ordered = sortBySchedule(cards.filter(showsOnAssignmentsTab));
  const continueVisit = ordered.find(isActiveVisit) ?? null;
  const nextJob = continueVisit ? null : ordered[0] ?? null;
  const lead = continueVisit ?? nextJob;
  return { continueVisit, nextJob, rest: ordered.filter((c) => c !== lead) };
}

/** Does the card's searchable text contain the (lower-cased) query? */
function matchesQuery(card: AssignmentCard, q: string): boolean {
  return searchText(card).indexOf(q) !== -1;
}

function searchText(card: AssignmentCard): string {
  const parts =
    card.type === 'BREAKDOWN'
      ? [card.vehicleNumber, card.vehicleModel, card.jobRef, card.location, card.summary]
      : [
          card.vehicleNumber,
          card.vehicleModel,
          card.detailNo,
          card.assignedDetailNo,
          card.jobRef,
          card.addressOfDetail,
          card.purposeOfDetail,
          card.assignedScope ?? card.jobScope,
        ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

/** Case-insensitive match on plate, model, job numbers, address and task. */
export function filterJobs<T extends AssignmentCard>(cards: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...cards];
  return cards.filter((c) => matchesQuery(c, q));
}

// ── Copy (list states come from @/lib/mobile/listState) ─────────────────────

export interface Copy {
  title: string;
  description: string;
}

export const JOBS_COPY = {
  activeEmpty: {
    title: "You're up to date — no jobs assigned right now",
    description: 'New jobs appear here when Traffic assigns them to you.',
  },
  completedEmpty: {
    title: 'No finished visits yet',
    description: 'Visits you finish appear here, newest first.',
  },
  offlineEmpty: {
    title: "Can't check for jobs while offline",
    description: 'No jobs are saved on this phone. Reconnect and refresh to check again.',
  },
  error: {
    title: "Couldn't load your jobs",
    description: 'This does not mean you have no jobs. Try again.',
  },
} as const satisfies Record<string, Copy>;

/** "No jobs match “SGL12”". */
export function noMatchCopy(query: string): Copy {
  return { title: `No jobs match “${query.trim()}”`, description: 'Check the plate or job number, or clear the search.' };
}
