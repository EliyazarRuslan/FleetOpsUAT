// Heartbeat rows for the scheduled Maximo jobs, kept in fc_sync_state (Data Sync page).
// Neither function throws: a state write must never break a sync run.
import { getPool, getReadPool, sql } from '@/lib/db';

export const SYNC_SOURCE = {
  sync: 'maximo-wo-sync',
  status: 'maximo-wo-status',
  reconcile: 'maximo-reconcile',
} as const;

export interface MaximoSyncStateInput {
  status: 'OK' | 'ERROR';
  count: number;
  marker?: string | null;
  message?: string | null;
}

export interface MaximoSyncStateRow {
  lastStatus: string | null;
  lastSyncedAt: Date | null;
  lastMarker: string | null;
}

export async function writeMaximoSyncState(source: string, state: MaximoSyncStateInput): Promise<void> {
  try {
    const pool = await getPool();
    await pool
      .request()
      .input('source', sql.NVarChar(64), source)
      .input('count', sql.Int, state.count)
      .input('marker', sql.NVarChar(64), state.marker ?? null)
      .input('keepMarker', sql.Bit, state.marker === undefined ? 1 : 0)
      .input('status', sql.NVarChar(32), state.status)
      .input('message', sql.NVarChar(2000), (state.message ?? '').slice(0, 2000))
      .query(`
        MERGE fc_sync_state AS t
        USING (VALUES (@source)) AS src(source) ON t.source = src.source
        WHEN MATCHED THEN UPDATE SET
          last_count    = @count,
          last_marker   = CASE WHEN @keepMarker = 1 THEN t.last_marker ELSE @marker END,
          last_synced_at = GETDATE(),
          last_status   = @status,
          last_message  = @message,
          updated_at    = GETDATE()
        WHEN NOT MATCHED THEN
          INSERT (source, last_count, last_marker, last_synced_at, last_status, last_message)
          VALUES (@source, @count, @marker, GETDATE(), @status, @message);
      `);
  } catch (e) {
    console.error('[maximo] failed to persist sync state:', e);
  }
}

/** Throws when the read fails; null only when there is no row. */
export async function loadMaximoSyncState(source: string): Promise<MaximoSyncStateRow | null> {
  const pool = await getReadPool();
  const r = await pool
    .request()
    .input('source', sql.NVarChar(64), source)
    .query<{ last_status: string | null; last_synced_at: Date | null; last_marker: string | null }>(
      'SELECT last_status, last_synced_at, last_marker FROM fc_sync_state WHERE source = @source',
    );
  const row = r.recordset[0];
  if (!row) return null;
  return {
    lastStatus: row.last_status ?? null,
    lastSyncedAt: row.last_synced_at instanceof Date ? row.last_synced_at : null,
    lastMarker: row.last_marker ?? null,
  };
}

export async function readMaximoSyncState(source: string): Promise<MaximoSyncStateRow | null> {
  try {
    return await loadMaximoSyncState(source);
  } catch (e) {
    console.error('[maximo] failed to read sync state:', e);
    return null;
  }
}
