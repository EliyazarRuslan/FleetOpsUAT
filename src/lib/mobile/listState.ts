/**
 * Honest list states for mobile screens. A list is only "empty" (= nothing
 * to do) when the server actually answered with nothing while online — a
 * failed request or an offline phone is never reported as "up to date".
 */

export type ListState = 'loading' | 'error' | 'offline-empty' | 'empty' | 'list';

export interface ListFacts {
  isLoading: boolean;
  isError: boolean;
  online: boolean;
  /** Visible rows for the current tab (after visibility rules). */
  count: number;
}

export function listState(f: ListFacts): ListState {
  if (f.count > 0) return 'list';
  if (f.isLoading) return 'loading';
  if (f.isError) return 'error';
  if (!f.online) return 'offline-empty';
  return 'empty';
}

/** Notice above a list that could not be refreshed; null when it is current. */
export function staleNotice(f: ListFacts, noun: string): string | null {
  if (f.count === 0) return null;
  if (f.isError) return `Couldn't refresh — showing ${noun} from your last check.`;
  if (!f.online) return `You're offline — showing ${noun} from your last check.`;
  return null;
}
