import { getReadPool } from '@/lib/db';

let ready = false;
let retryAt = 0;
let pending: Promise<boolean> | undefined;

async function probe() {
  try {
    const pool = await getReadPool();
    const { recordset } = await pool.request().query<{ ready: number }>(`
      SELECT CASE WHEN COL_LENGTH('dbo.fc_detailing_jobs','agreement_no') IS NOT NULL
        AND COL_LENGTH('dbo.fc_detailing_jobs','agreement_status') IS NOT NULL
        AND COL_LENGTH('dbo.fc_detailing_jobs','agreement_source') IS NOT NULL
        AND COL_LENGTH('dbo.fc_detailing_jobs','agreement_checked_at') IS NOT NULL
      THEN 1 ELSE 0 END AS ready`);
    ready = recordset[0]?.ready === 1;
  } catch (error) {
    console.error('[agreement] column check failed:', error instanceof Error ? error.message : String(error));
  }
  retryAt = Date.now() + 60000;
  return ready;
}

export async function agreementColumnsReady(): Promise<boolean> {
  if (ready || Date.now() < retryAt) return ready;
  pending ??= probe().finally(() => { pending = undefined; });
  return pending;
}
