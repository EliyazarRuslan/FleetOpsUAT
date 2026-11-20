// Scheduled reader of Maximo work-order statuses into fc_maximo_work_orders. Never throws.
import { getReadPool } from '@/lib/db';
import { maximoSyncMode } from './config';
import { maximoPorts } from './gateway';
import { hasMaximoSyncSchema } from './schema';
import { listOpenWorkOrders, saveStatuses } from './store';
import { SYNC_SOURCE, writeMaximoSyncState } from './syncState';

export interface StatusPollResult {
  skipped: 'off' | 'no-schema' | null;
  read: number;
  changed: number;
}

const OPEN_LIMIT = 1000;

export async function runMaximoStatusPoll(): Promise<StatusPollResult> {
  const mode = maximoSyncMode();
  if (mode === 'off') return { skipped: 'off', read: 0, changed: 0 };

  let read = 0;
  let changed = 0;
  let failure: unknown = null;
  try {
    if (!(await hasMaximoSyncSchema(await getReadPool()))) return { skipped: 'no-schema', read: 0, changed: 0 };
    const refs = await listOpenWorkOrders(OPEN_LIMIT, mode);
    if (refs.length > 0) {
      const statuses = await maximoPorts(mode).gateway.readStatuses(refs);
      read = statuses.length;
      changed = await saveStatuses(statuses);
    }
  } catch (e) {
    failure = e;
    read = 0;
    changed = 0;
    console.error('[maximo] status poll failed:', e);
  }

  const summary = `read ${read} · changed ${changed}`;
  await writeMaximoSyncState(SYNC_SOURCE.status, {
    status: failure ? 'ERROR' : 'OK',
    count: read,
    message: failure ? `${summary} · ${failure instanceof Error ? failure.message : String(failure)}` : summary,
  });
  return { skipped: null, read, changed };
}
