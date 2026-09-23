/** One-off data fix. Run --apply only after database-owner approval.
 *
 * Mobile SSO logins used to overwrite mobile_users.full_name with the Entra
 * displayName, which for shared CCR/SRT accounts is the code ("CCR_1634"),
 * clobbering the name curated on the web Users page. Login no longer does
 * that; this copies the web name back onto every mobile row that drifted.
 * Idempotent — a second run finds nothing to change.
 *
 *   npx tsx --env-file=.env.local scripts/sync-mobile-user-names.ts          # preview (read-only)
 *   npx tsx --env-file=.env.local scripts/sync-mobile-user-names.ts --apply  # update
 */
import { getPool, getReadPool } from '../src/lib/db';

const DRIFTED = `
  FROM mobile_users mu
  CROSS APPLY (
    SELECT TOP 1 LTRIM(RTRIM(u.full_name)) AS web_name
    FROM users u
    WHERE LOWER(u.email) = LOWER(mu.email)
      AND NULLIF(LTRIM(RTRIM(u.full_name)), '') IS NOT NULL
  ) wu
  WHERE ISNULL(mu.full_name, '') <> wu.web_name`;

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');

  const read = await getReadPool();
  const preview = await read.request().query<{ email: string; mobile_name: string | null; web_name: string }>(
    `SELECT mu.email, mu.full_name AS mobile_name, wu.web_name ${DRIFTED} ORDER BY mu.email`,
  );
  console.table(preview.recordset);
  console.log(`${preview.recordset.length} mobile user name(s) differ from the web Users name.`);

  if (!apply) {
    console.log('Preview only — re-run with --apply to update.');
    return;
  }
  if (preview.recordset.length === 0) return;

  const write = await getPool();
  const result = await write.request().query(
    `UPDATE mu SET mu.full_name = wu.web_name, mu.updated_at = GETDATE() ${DRIFTED}`,
  );
  console.log(`Updated ${result.rowsAffected[0] ?? 0} row(s).`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[sync-mobile-user-names] failed:', err);
    process.exit(1);
  });
