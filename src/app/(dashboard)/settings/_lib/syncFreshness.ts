import type { SemanticTone } from '@/components/ui/StatusBadge';

/** Data older than this is stale — every automated import runs at least daily. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** fc_sync_state.source → the scheduled job (fc_cron_settings.job_key) that feeds it. */
export const SYNC_SOURCE_JOB: Readonly<Record<string, string>> = {
  'fleet-listing-maximo': 'fleet_listing',
  'maximo-wo-sync': 'maximo_wo_sync',
  'maximo-wo-status': 'maximo_wo_status',
};

export interface SyncFreshnessInput {
  lastStatus: string | null;
  lastSyncedAt: string | null;
  /** Scheduled job state; undefined when no job is linked (or not loaded yet). */
  jobEnabled: boolean | undefined;
  now: number;
}

export interface SyncFreshness {
  tone: SemanticTone;
  label: string;
  /** Plain-language explanation for the row, '' when all is well. */
  reason: string;
  stale: boolean;
  jobDisabled: boolean;
}

function ageText(ms: number): string {
  if (ms >= DAY_MS) {
    const days = Math.floor(ms / DAY_MS);
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  const hours = Math.floor(ms / HOUR_MS);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

function staleness(lastSyncedAt: string | null, now: number): { stale: boolean; age: string | null } {
  const ts = lastSyncedAt ? new Date(lastSyncedAt).getTime() : Number.NaN;
  if (Number.isNaN(ts)) return { stale: true, age: null };
  const ageMs = Math.max(0, now - ts);
  return { stale: ageMs >= STALE_AFTER_MS, age: ageText(ageMs) };
}

/**
 * One rule for "is this import healthy?":
 *   ERROR last run              → red
 *   never synced                → amber
 *   last sync ≥ 24h ago         → amber (red when its scheduled job is also disabled)
 *   scheduled job disabled      → amber even when fresh — it will go stale
 *   otherwise                   → green
 */
export function syncFreshness({ lastStatus, lastSyncedAt, jobEnabled, now }: SyncFreshnessInput): SyncFreshness {
  const jobDisabled = jobEnabled === false;
  const { stale, age } = staleness(lastSyncedAt, now);
  const jobNote = jobDisabled ? ' The scheduled job is disabled.' : '';

  if (lastStatus === 'ERROR') {
    return { tone: 'danger', label: 'Error', reason: `Last run failed.${jobNote}`, stale, jobDisabled };
  }
  if (age === null) {
    return { tone: 'warning', label: 'Never synced', reason: `No successful sync recorded.${jobNote}`, stale: true, jobDisabled };
  }
  if (stale) {
    return {
      tone: jobDisabled ? 'danger' : 'warning',
      label: 'Stale',
      reason: `Last sync ${age} ago — older than 24 hours.${jobNote}`,
      stale,
      jobDisabled,
    };
  }
  if (jobDisabled) {
    return { tone: 'warning', label: lastStatus ?? 'OK', reason: 'The scheduled job is disabled, so this will go stale.', stale, jobDisabled };
  }
  return { tone: 'success', label: lastStatus ?? 'OK', reason: '', stale, jobDisabled };
}
