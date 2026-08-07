import { getPool, sql } from '@/lib/db';

/**
 * fc_integration_messages access — durable log + outbox for the Maximo
 * integration (see scripts/add-integration-messages-table.ts).
 *
 * Inbound rows dedupe on (source, external_msg_id) via a filtered unique
 * index, so Maximo redeliveries are acknowledged without reprocessing.
 */

const SOURCE = 'MAXIMO';

/** MSSQL duplicate-key error numbers (unique index / constraint violation). */
const DUPLICATE_KEY_ERRORS = new Set([2601, 2627]);

export interface RecordInboundParams {
  iface: string;
  externalMsgId?: string | null;
  correlationId?: string | null;
  payload: unknown;
}

export type RecordInboundResult = { duplicate: true; id: null } | { duplicate: false; id: number };

export async function recordInbound(params: RecordInboundParams): Promise<RecordInboundResult> {
  const pool = await getPool();
  try {
    const result = await pool
      .request()
      .input('iface', sql.NVarChar(60), params.iface)
      .input('extId', sql.NVarChar(100), params.externalMsgId ?? null)
      .input('correlation', sql.NVarChar(100), params.correlationId ?? null)
      .input('payload', sql.NVarChar(sql.MAX), JSON.stringify(params.payload))
      .query(`
        INSERT INTO fc_integration_messages (direction, source, iface, external_msg_id, correlation_id, payload, status)
        OUTPUT INSERTED.id
        VALUES ('IN', '${SOURCE}', @iface, @extId, @correlation, @payload, 'RECEIVED')
      `);
    return { duplicate: false, id: result.recordset[0].id as number };
  } catch (error: unknown) {
    const number = (error as { number?: number }).number;
    if (number !== undefined && DUPLICATE_KEY_ERRORS.has(number)) {
      return { duplicate: true, id: null };
    }
    throw error;
  }
}

export async function markProcessed(id: number): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('id', sql.Int, id)
    .query(`
      UPDATE fc_integration_messages
      SET status = 'PROCESSED', processed_at = SYSUTCDATETIME(), attempts = attempts + 1
      WHERE id = @id
    `);
}

export async function markError(id: number, message: string): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('id', sql.Int, id)
    .input('error', sql.NVarChar(1000), message.slice(0, 1000))
    .query(`
      UPDATE fc_integration_messages
      SET status = 'ERROR', error = @error, processed_at = SYSUTCDATETIME(), attempts = attempts + 1
      WHERE id = @id
    `);
}

export interface QueueOutboundParams {
  iface: string;
  correlationId: string;
  payload: unknown;
}

/**
 * Outbox enqueue for FleetOps → Maximo pushes (WO create / status). Written in
 * the caller's flow; a dispatcher (Phase 2 build) drains QUEUED rows and calls
 * the Maximo MIF REST enterprise services.
 */
export async function queueOutbound(params: QueueOutboundParams): Promise<number> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('iface', sql.NVarChar(60), params.iface)
    .input('correlation', sql.NVarChar(100), params.correlationId)
    .input('payload', sql.NVarChar(sql.MAX), JSON.stringify(params.payload))
    .query(`
      INSERT INTO fc_integration_messages (direction, source, iface, correlation_id, payload, status)
      OUTPUT INSERTED.id
      VALUES ('OUT', '${SOURCE}', @iface, @correlation, @payload, 'QUEUED')
    `);
  return result.recordset[0].id as number;
}

export interface IntegrationStatsRow {
  direction: string;
  iface: string;
  status: string;
  count: number;
  latest: Date | null;
}

/** Per-interface counts for the monitoring endpoint — the "did it die silently" guard. */
export async function getIntegrationStats(): Promise<IntegrationStatsRow[]> {
  const pool = await getPool();
  const result = await pool.request().query(`
    SELECT direction, iface, status, COUNT(*) AS count, MAX(received_at) AS latest
    FROM fc_integration_messages
    GROUP BY direction, iface, status
    ORDER BY direction, iface, status
  `);
  return result.recordset.map((row: Record<string, unknown>) => ({
    direction: row.direction as string,
    iface: row.iface as string,
    status: row.status as string,
    count: row.count as number,
    latest: (row.latest as Date | null) ?? null,
  }));
}
