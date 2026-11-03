// The one write-pool transaction wrapper of the vendor portal: begin, run,
// commit — or roll back (logged, never masking the original error) and
// rethrow. Callers add their own error mapping (lifecycle.core.ts withTx maps
// lock contention to "busy"; release.ts lets it surface as SKIPPED/409).
import { getPool, sql } from '@/lib/db';

export async function inWriteTransaction<T>(work: (tx: sql.Transaction) => Promise<T>, label: string): Promise<T> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const out = await work(tx);
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error(`[vendor-portal] ${label} rollback failed:`, e));
    throw error;
  }
}
