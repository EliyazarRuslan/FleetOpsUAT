/**
 * Sample data (on request): one Completed Limousine job (Disposal) and one
 * Completed Chauffeur job, to try Edit Details / Edit Charges on Completed jobs.
 * Codes are issued like the app does (Limousine: YYMMDD + daily sequence in base 32;
 * Chauffeur: C + today's DDMMYY + running number).
 * Both are marked "Sample completed job — safe to delete." in their notes.
 *
 * Dry run (inserts inside a transaction, then rolls back — nothing is saved):
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/seed-completed-limousine-samples.ts
 * Apply:
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/seed-completed-limousine-samples.ts --apply
 */
import { getPool, sql } from '../src/lib/db';
import {
  composeBookingNotes, formatJobCodeLine, jobCodeDatePrefix, jobCodeOf, limousineJobIdDatePrefix, nextJobCode, nextLimousineJobId,
} from '../src/lib/limousineTrip';
import { CHAUFFEUR_CODE_PREFIX } from '../src/lib/chauffeurJobs';
import { limousineHeaderLines } from '../src/server/limousineJobs';

const APPLY = process.argv.includes('--apply');
const SAMPLE_NOTE = 'Sample completed job — safe to delete.';

async function firstOption(tx: sql.Transaction, kind: string, fallback: string): Promise<string> {
  const r = await new sql.Request(tx).input('kind', sql.VarChar(20), kind)
    .query<{ name: string }>('SELECT TOP 1 name FROM dbo.fc_limousine_options WHERE kind = @kind ORDER BY name');
  return r.recordset[0]?.name ?? fallback;
}

async function run() {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const acct = await new sql.Request(tx).query<{ id: string; first_name: string; last_name: string; company_name: string }>(
      'SELECT TOP 1 id, first_name, last_name, company_name FROM dbo.Limousine ORDER BY company_name',
    );
    const a = acct.recordset[0];
    if (!a) throw new Error('No Limousine account on record — add one in Limousine → Accounts first.');
    const person = `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim();
    const accountName = a.company_name ? `${person} (${a.company_name})` : person;
    const driver = await firstOption(tx, 'DRIVER', 'Sample Driver');
    const vehicle = await firstOption(tx, 'VEHICLE', 'SBA1234A');
    const vehicleType = await firstOption(tx, 'VEHICLE_TYPE', 'V-Class');
    const now = new Date();
    const chauffeurToday = jobCodeDatePrefix(now);
    const limousineToday = limousineJobIdDatePrefix(now);

    // ── Limousine: a Disposal on 2 Oct 2026, 0900 – 1800hrs, In house, Completed.
    await new sql.Request(tx).query(`
      DECLARE @lock INT;
      EXEC @lock = sp_getapplock @Resource = 'limousine-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      IF @lock < 0 THROW 50001, 'Could not reserve a job code', 1;
    `);
    const lIssued = await new sql.Request(tx)
      .query<{ notes: string | null }>(`SELECT notes FROM bookings WHERE notes LIKE N'%Job code: ______%'`);
    const lCode = nextLimousineJobId(limousineToday, lIssued.recordset.flatMap((r) => jobCodeOf(r.notes) ?? []));
    const header = limousineHeaderLines({
      serviceType: 'DISPOSAL', pickupTime: '09:00', dropoffTime: '18:00',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'Marina Bay Sands Hotel Lobby' }], dropoffs: [],
      guestName: 'Sample Guest', guestPhone: '91234567',
      jobType: 'IN_HOUSE', driverName: driver, vehicleName: vehicle, vehicleType,
    });
    const lNotes = composeBookingNotes([formatJobCodeLine(lCode), ...header], SAMPLE_NOTE);
    const lInserted = await new sql.Request(tx)
      .input('assetnum', sql.VarChar(50), vehicle)
      .input('customer_name', sql.VarChar(200), accountName)
      .input('customer_code', sql.VarChar(50), a.id)
      .input('notes', sql.NVarChar, lNotes)
      .query<{ id: string }>(`
        INSERT INTO bookings (id, assetnum, customer_name, customer_code, start_date, end_date, status, notes, created_at)
        OUTPUT INSERTED.id
        VALUES (NEWID(), @assetnum, @customer_name, @customer_code, '2026-10-02', '2026-10-02', 'COMPLETED', @notes, GETDATE())
      `);

    // ── Chauffeur: 3 Oct 2026, 0900 – 1800hrs, driver set, Completed.
    await new sql.Request(tx).query(`
      DECLARE @lock INT;
      EXEC @lock = sp_getapplock @Resource = 'chauffeur-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      IF @lock < 0 THROW 50001, 'Could not reserve a job code', 1;
    `);
    const cPrefix = `${CHAUFFEUR_CODE_PREFIX}${chauffeurToday}`;
    const cIssued = await new sql.Request(tx).input('like', sql.NVarChar(20), `${cPrefix}%`)
      .query<{ job_code: string }>('SELECT job_code FROM dbo.fc_chauffeur_jobs WHERE job_code LIKE @like');
    const cCode = nextJobCode(cPrefix, cIssued.recordset.map((r) => r.job_code));
    const cInserted = await new sql.Request(tx)
      .input('job_code', sql.NVarChar(12), cCode)
      .input('account_id', sql.NVarChar(50), a.id)
      .input('account_name', sql.NVarChar(200), accountName)
      .input('driver_name', sql.NVarChar(200), driver)
      .input('notes', sql.NVarChar(sql.MAX), SAMPLE_NOTE)
      .query<{ id: string }>(`
        INSERT INTO dbo.fc_chauffeur_jobs (job_code, account_id, account_name, customer_name, customer_phone,
          job_date, start_time, end_time, driver_name, location, entering_malaysia, notes, status)
        OUTPUT INSERTED.id
        VALUES (@job_code, @account_id, @account_name, N'Sample Customer', '91234567',
          '2026-10-03', '09:00', '18:00', @driver_name, N'Changi Business Park', 0, @notes, 'COMPLETED')
      `);

    console.log(`Account: ${accountName}  ·  Driver: ${driver}  ·  Vehicle: ${vehicle}  ·  Vehicle type: ${vehicleType}`);
    console.log(`  Limousine #${lCode}  Disposal  2 Oct 2026 0900hrs – 1800hrs  COMPLETED  (${lInserted.recordset[0].id})`);
    console.log(`  Chauffeur #${cCode}  3 Oct 2026 0900hrs – 1800hrs  COMPLETED  (${cInserted.recordset[0].id})`);
    if (!APPLY) {
      await tx.rollback();
      console.log('Dry run: rolled back — nothing saved. Re-run with --apply to create them.');
    } else {
      await tx.commit();
      console.log('Applied: both sample jobs created.');
    }
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}

run().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
