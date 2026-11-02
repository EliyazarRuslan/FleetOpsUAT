/**
 * Re-seals AI provider keys after a master-key rotation.
 *
 *   1. Set FLEETOPS_AI_SECRETS_KEY_PREVIOUS = old key, FLEETOPS_AI_SECRETS_KEY = new key.
 *   2. npx tsx scripts/rotate-ai-provider-keys.ts --dry-run   (lists rows to re-seal)
 *   3. npx tsx scripts/rotate-ai-provider-keys.ts
 *   4. When Settings shows no "needs rotation", remove _PREVIOUS and restart.
 *
 * Each row whose key_kid differs from the current kid is opened with the
 * current/previous key and sealed again with the current key, guarded on the
 * old ciphertext so a concurrent admin edit is never overwritten. Every write
 * bumps config_version. Idempotent; prints ids and names only, never keys.
 *
 * Needs sign-off before running against a live DB.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, getReadPool, sql } from '../src/lib/db';
import { currentKid, openSecret, providerKeyAad, sealSecret } from '../src/server/ai/secretBox';

interface Row {
  id: string;
  name: string;
  endpoint: string;
  key_ciphertext: string;
  key_kid: string;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const kid = currentKid();
  if (!kid) throw new Error('FLEETOPS_AI_SECRETS_KEY is missing or invalid.');

  const read = await getReadPool();
  const r = await read.request()
    .input('kid', sql.NVarChar(16), kid)
    .query(`SELECT CONVERT(NVARCHAR(36), id) AS id, name, endpoint, key_ciphertext, key_kid
            FROM fc_ai_providers WHERE key_kid <> @kid`);
  const rows = r.recordset as Row[];
  console.log(`${rows.length} provider key(s) sealed with an older master key.`);

  let resealed = 0;
  let failed = 0;
  const write = dryRun ? null : await getPool();
  for (const row of rows) {
    const id = row.id.toLowerCase();
    const aad = providerKeyAad(id, row.endpoint);
    let plain: string;
    try {
      plain = openSecret(row.key_ciphertext, aad);
    } catch {
      failed++;
      console.warn(`  cannot open "${row.name}" (${id}); re-enter its key in Settings → AI Providers.`);
      continue;
    }
    if (!write) {
      console.log(`  would re-seal "${row.name}" (${id})`);
      continue;
    }
    const sealed = sealSecret(plain, aad);
    // Sequential on purpose: one guarded transaction per row.
    const res = await write.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('old', sql.NVarChar(1200), row.key_ciphertext)
      .input('ct', sql.NVarChar(1200), sealed.sealed)
      .input('kid', sql.NVarChar(16), sealed.kid)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRAN;
          UPDATE fc_ai_providers SET key_ciphertext = @ct, key_kid = @kid, updated_at = GETDATE(), updated_by = N'rotate-ai-provider-keys'
          WHERE id = @id AND key_ciphertext = @old;
          DECLARE @n INT = @@ROWCOUNT;
          IF @n = 1
            UPDATE fc_ai_settings_meta SET config_version = config_version + 1, updated_at = GETDATE() WHERE id = 1;
        COMMIT;
        SELECT @n AS n;`);
    if (Number(res.recordset[0]?.n ?? 0) === 1) {
      resealed++;
      console.log(`  re-sealed "${row.name}" (${id})`);
    } else {
      console.warn(`  skipped "${row.name}" (${id}): changed concurrently; re-run.`);
    }
  }
  console.log(dryRun ? 'Dry run: nothing written.' : `Re-sealed ${resealed}; could not open ${failed}.`);
  process.exit(failed > 0 ? 2 : 0);
}

main().catch((err) => {
  console.error('Rotation failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
