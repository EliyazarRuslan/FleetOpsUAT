import type { SemanticTone } from '@/components/ui/StatusBadge';
import type { LogAction, SyncStatus } from '@/lib/maximo/types';

/** Plain words for the screen — identifiers never reach the page. */
export const STATE_LABEL: Record<SyncStatus, string> = {
  SYNCED: 'In step',
  PENDING: 'Waiting',
  HELD: 'Held',
  FAILED: 'Failed',
};

/** Display order of the count badges (not the order of SYNC_STATUSES). */
export const COUNT_ORDER: readonly SyncStatus[] = ['SYNCED', 'PENDING', 'HELD', 'FAILED'];

export const STATE_TONE: Record<SyncStatus, SemanticTone> = {
  SYNCED: 'success',
  PENDING: 'neutral',
  HELD: 'warning',
  FAILED: 'danger',
};

export const ACTION_LABEL: Record<LogAction, string> = {
  CREATE: 'Work order created',
  ADOPT: 'Existing work order linked',
  UPDATE: 'Work order updated',
  HOLD: 'Put on hold',
  RETRY: 'Will try again',
  FAIL: 'Failed',
  REQUEUE: 'Queued again by a person',
};

/** Actions whose log detail says why, and so is shown on screen. */
export const ACTIONS_WITH_REASON: readonly LogAction[] = ['HOLD', 'FAIL'];

export const NO_PLATE = 'No plate';
export const MISSING = '—';
