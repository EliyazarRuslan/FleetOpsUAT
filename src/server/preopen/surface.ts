// Whether the pre-open surface exists here: the flag on AND the schema present
// (HARD RULE 4). The flag is read first, so with it off no pool is opened and
// the schema is never probed. Shared by the route wrapper, /api/me/nav and the
// /pre-open layout.
import { getReadPool } from '@/lib/db';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { hasPreopenQcSchema } from './schema';

export async function preopenSurfaceOn(): Promise<boolean> {
  return preopenQcEnabled() && hasPreopenQcSchema(await getReadPool());
}
