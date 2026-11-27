/**
 * Demo data (on request): Limousine (and optionally Chauffeur) jobs across the three
 * TEST-ACCOUNT-00x accounts, to see the job lists, Calendar and Repeat Jobs with realistic data.
 * Built through the New Job mapping (buildNewJob) and stored like POST /api/bookings:
 * Job IDs issued under the same lock, from today's date prefix.
 *
 * Mix: Transfers (address / airport) and Disposals, In-House / Farm-Out / Unassigned,
 * random addresses, step descriptions, Booked-by contacts (the account's own
 * contact or a new name), passengers and PO refs. Dates spread over a few weeks
 * around today, or over --from..--to. Every job's notes carry DEMO_NOTE (and the
 * batch's seed) so they can be removed together.
 *
 * Options:
 *   --limo N        Limousine jobs (default 30)
 *   --chauffeur N   Chauffeur jobs (default 0)
 *   --from YYYY-MM-DD --to YYYY-MM-DD   date span (default: around today)
 *   --seed N        PRNG seed = batch id (default 20261125); a batch can only be added once
 *   --contract CODE:FROM:TO   also add a Master contract (standard, peak and chauffeur
 *                   rates) for that account, e.g. TEST-ACCOUNT-002:2026-11-01:2026-11-30;
 *                   skipped if it would overlap an existing one. --delete does not remove it.
 *
 * Dry run (inserts in a transaction, then rolls back):
 *   $env:DOTENV_CONFIG_PATH='.env.local'; npx tsx -r dotenv/config scripts/seed-limousine-demo-jobs.ts
 * Apply:   ... scripts/seed-limousine-demo-jobs.ts --apply
 * Remove:  ... scripts/seed-limousine-demo-jobs.ts --delete [--apply]   (every demo batch, Limousine and Chauffeur)
 * Refuses to run unless connected to GBCR_Platform on GBWH03V.
 */
import { getPool, sql } from '../src/lib/db';
import { composeBookingNotes, formatJobCodeLine, jobCodeOf, limousineJobIdDatePrefix, nextLimousineJobId, parseLimousineNotes } from '../src/lib/limousineTrip';
import { noAdditionalItems, transferDropoffDate } from '../src/lib/limousineTrip';
import { limousineHeaderLines, type LimousineHeaderFields } from '../src/server/limousineJobs';
import { jobCodeDatePrefix, nextJobCode } from '../src/lib/limousineTrip';
import { CHAUFFEUR_CODE_PREFIX } from '../src/lib/chauffeurJobs';
import { CHAUFFEUR_RATE_FIELDS, emptyRateValues, type RateValues } from '../src/lib/limousineRates';
import { emptyAccountMasterRateValues, type AccountMasterRateRow } from '../src/lib/limousineAccountRates';
import { replaceAccountMasterRateValues } from '../src/server/limousineAccountMasterRates';
import { buildNewJob, emptyNewJobAccount, IN_HOUSE_CAR_VEHICLE_TYPES, type NewJobAccount, type RouteStep } from '../src/app/(dashboard)/limousine/_lib/newJob';
import { shiftYmd } from '../src/lib/limousineRepeat';

const APPLY = process.argv.includes('--apply');
const DELETE = process.argv.includes('--delete');
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const LIMO_COUNT = Number(arg('limo') ?? 30);
const CHAUFFEUR_COUNT = Number(arg('chauffeur') ?? 0);
const FROM = arg('from');
const TO = arg('to');
const SEED = Number(arg('seed') ?? 20261125);
const CONTRACT = arg('contract');
const YMD = /^\d{4}-\d{2}-\d{2}$/;
if (![LIMO_COUNT, CHAUFFEUR_COUNT, SEED].every(Number.isInteger) || (FROM && !YMD.test(FROM)) || (TO && !YMD.test(TO)) || Boolean(FROM) !== Boolean(TO)) {
  throw new Error('Bad options — see the header for usage');
}
const DEMO_NOTE = 'Demo job — safe to delete.';
const BATCH_NOTE = `Demo batch ${SEED}.`;
const ACCOUNT_CODES = ['TEST-ACCOUNT-001', 'TEST-ACCOUNT-002', 'TEST-ACCOUNT-003'];

// Seeded PRNG: the dry run and --apply produce the same jobs.
let seed = SEED;
const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const chance = (p: number) => rand() < p;

const ADDRESSES = [
  { street: '10 Bayfront Avenue', postal: '018956' }, { street: '1 Raffles Place', postal: '048616' },
  { street: '80 Pasir Panjang Road', postal: '117372' }, { street: '2 Orchard Turn', postal: '238801' },
  { street: '1 Harbourfront Walk', postal: '098585' }, { street: '50 Jurong Gateway Road', postal: '608549' },
  { street: '8 Sentosa Gateway', postal: '098269' }, { street: '6 Raffles Boulevard', postal: '039594' },
  { street: '1 Fusionopolis Way', postal: '138632' }, { street: '391 Orchard Road', postal: '238872' },
  { street: '2 Changi Business Park Avenue 1', postal: '486015' }, { street: '18 Marina Gardens Drive', postal: '018953' },
  { street: '9 Tampines Grande', postal: '528735' }, { street: '1 Woodlands Square', postal: '738099' },
  { street: '30 Biopolis Street', postal: '138671' }, { street: '7 Temasek Boulevard', postal: '038987' },
  { street: '100 Beach Road', postal: '189702' }, { street: '1 Cuscaden Road', postal: '249715' },
  { street: '5 Straits View', postal: '018935' }, { street: '61 Science Park Road', postal: '117525' },
  { street: '23 Church Street', postal: '049481' }, { street: '1 Kim Seng Promenade', postal: '237994' },
];
const DESCRIPTIONS = [
  'Main lobby', 'Hotel porch — meet at concierge', 'Office tower, Level 1 drop-off', 'Side entrance, taxi stand',
  'Residence — guard house', 'Conference centre, Hall 3', 'Basement 2 car park lift lobby', 'Client HQ reception',
  'Restaurant entrance', 'Clinic main gate', 'Event venue VIP entrance', 'Serviced apartment lobby',
];
const AIRPORTS = ['Changi Airport T1', 'Changi Airport T2', 'Changi Airport T3', 'Changi Airport T4', 'Seletar Airport'];
const FLIGHT_PREFIXES = ['SQ', 'TR', 'CX', 'MH', 'QF', 'EK', 'NH', 'BA'];
const FIRST = ['Jordan', 'Morgan', 'Riley', 'Avery', 'Quinn', 'Rowan', 'Skyler', 'Harper', 'Emerson', 'Kai', 'Wei Ling', 'Arjun', 'Siti', 'Hiroshi', 'Mei', 'Daniel', 'Priya', 'Marcus', 'Aisha', 'Ethan'];
const LAST = ['Tan', 'Lim', 'Ng', 'Wong', 'Kumar', 'Rahman', 'Lee', 'Chen', 'Goh', 'Ong', 'Sato', 'Fernandez', 'Smith', 'Nair', 'Teo', 'Yeo'];
const STEP_NOTES = ['Guest has 2 large luggage', 'Call passenger on arrival', 'Name board required', 'Wait at arrival hall exit', 'VIP — bottled water and towels', ''];
const JOB_NOTES = ['Corporate roadshow', 'Airport transfer for visiting director', 'Wedding party transport', 'Client site visit', 'Board meeting day', 'Hotel to conference shuttle', 'Family holiday arrival', 'Medical appointment run'];

const phone = () => `+65 ${pick(['8', '9'])}${int(100, 999)} ${int(1000, 9999)}`;
const personName = () => `${pick(FIRST)} ${pick(LAST)}`;
const emailOf = (name: string, domain: string) => `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@${domain}`;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}${String(min % 60).padStart(2, '0')}`;

let stepId = 0;
function step(type: RouteStep['type'], date: string, startMin: number, endMin: number | null, over: Partial<RouteStep> = {}): RouteStep {
  const address = pick(ADDRESSES);
  return {
    id: `s${++stepId}`, type, locationType: 'Address', pickupDate: date, pickupTime: hhmm(startMin), dropoffTime: endMin == null ? '' : hhmm(endMin),
    description: pick(DESCRIPTIONS), postal: address.postal, street: address.street, airportName: '', flight: '', eta: '', notes: chance(0.4) ? pick(STEP_NOTES) : '',
    ...over,
  };
}

interface Account { id: string; account_code: string; company_name: string; prefix: string | null; first_name: string; last_name: string; account_email: string | null; office_phone: string | null }

async function guardTarget(pool: sql.ConnectionPool) {
  const r = await pool.request().query<{ db: string; server: string }>(`SELECT DB_NAME() AS db, CAST(SERVERPROPERTY('MachineName') AS NVARCHAR(128)) AS server`);
  const { db, server } = r.recordset[0] ?? {};
  if (db !== 'GBCR_Platform' || !server?.toUpperCase().startsWith('GBWH03V')) throw new Error(`Refusing to run on ${server ?? '?'}/${db ?? '?'}`);
}

async function options(tx: sql.Transaction, kind: string): Promise<string[]> {
  const r = await new sql.Request(tx).input('kind', sql.VarChar(20), kind).query<{ name: string }>('SELECT name FROM dbo.fc_limousine_options WHERE kind = @kind ORDER BY name');
  return r.recordset.map((x) => x.name);
}

async function removeDemoJobs(tx: sql.Transaction) {
  const r = await new sql.Request(tx).input('note', sql.NVarChar(200), `%${DEMO_NOTE}%`).query<{ n: number; chauffeur: number }>(`
    DECLARE @ids TABLE (id UNIQUEIDENTIFIER);
    INSERT INTO @ids SELECT id FROM bookings WHERE notes LIKE @note;
    IF OBJECT_ID('dbo.fc_limousine_job_charges', 'U') IS NOT NULL DELETE FROM dbo.fc_limousine_job_charges WHERE booking_id IN (SELECT id FROM @ids);
    IF OBJECT_ID('dbo.fc_limousine_job_subcon_costs', 'U') IS NOT NULL DELETE FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id IN (SELECT id FROM @ids);
    DELETE FROM bookings WHERE id IN (SELECT id FROM @ids);
    DECLARE @chauffeur INT = 0;
    IF OBJECT_ID('dbo.fc_chauffeur_jobs', 'U') IS NOT NULL
    BEGIN
      DELETE FROM dbo.fc_chauffeur_jobs WHERE notes LIKE @note;
      SET @chauffeur = @@ROWCOUNT;
    END
    SELECT (SELECT COUNT(*) FROM @ids) AS n, @chauffeur AS chauffeur;
  `);
  return `${r.recordset[0]?.n ?? 0} Limousine and ${r.recordset[0]?.chauffeur ?? 0} Chauffeur`;
}

async function run() {
  const pool = await getPool();
  await guardTarget(pool);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    if (DELETE) {
      const n = await removeDemoJobs(tx);
      if (APPLY) { await tx.commit(); console.log(`Applied: removed ${n} demo jobs.`); }
      else { await tx.rollback(); console.log(`Dry run: would remove ${n} demo jobs. Re-run with --delete --apply.`); }
      return;
    }

    const accountsRequest = new sql.Request(tx);
    ACCOUNT_CODES.forEach((code, i) => accountsRequest.input(`code${i}`, sql.NVarChar(100), code));
    const accounts = (await accountsRequest.query<Account>(`
      SELECT CAST(id AS NVARCHAR(50)) AS id, account_code, company_name, prefix, first_name, last_name, account_email, office_phone
      FROM dbo.Limousine WHERE account_code IN (${ACCOUNT_CODES.map((_, i) => `@code${i}`).join(', ')}) ORDER BY account_code
    `)).recordset;
    if (accounts.length !== ACCOUNT_CODES.length) throw new Error(`Expected the ${ACCOUNT_CODES.length} test accounts, found ${accounts.length} — run seed-limousine-test-accounts.ts first.`);
    // The first batch (seed 20261125) predates the batch tag: any demo job then counts as it.
    const batchLike = SEED === 20261125 ? `%${DEMO_NOTE}%` : `%${BATCH_NOTE}%`;
    const existingDemo = await new sql.Request(tx).input('note', sql.NVarChar(200), batchLike)
      .query<{ n: number }>(`SELECT (SELECT COUNT(*) FROM bookings WHERE notes LIKE @note)
        + (CASE WHEN OBJECT_ID('dbo.fc_chauffeur_jobs', 'U') IS NULL THEN 0 ELSE (SELECT COUNT(*) FROM dbo.fc_chauffeur_jobs WHERE notes LIKE @note) END) AS n`);
    if (existingDemo.recordset[0].n > 0) throw new Error(`Demo batch ${SEED} already exists (${existingDemo.recordset[0].n} jobs) — use another --seed, or remove demo jobs with --delete --apply.`);

    const drivers = (await options(tx, 'DRIVER'));
    const driverPool = drivers.length >= 3 ? drivers : [...drivers, 'Ahmad Rizal', 'Kelvin Ho', 'Ravi Shankar', 'Lucas Tan'];
    const cars = Object.entries(IN_HOUSE_CAR_VEHICLE_TYPES);
    const vehicleTypes = await options(tx, 'VEHICLE_TYPE');
    const subcons = (await new sql.Request(tx).query<{ id: string; name: string }>(`IF OBJECT_ID('dbo.fc_limousine_subcons', 'U') IS NOT NULL SELECT CAST(id AS NVARCHAR(50)) AS id, name FROM dbo.fc_limousine_subcons ORDER BY name ELSE SELECT CAST(NULL AS NVARCHAR(50)) AS id, CAST(NULL AS NVARCHAR(200)) AS name WHERE 1 = 0`)).recordset;

    await new sql.Request(tx).query(`
      DECLARE @lock INT;
      EXEC @lock = sp_getapplock @Resource = 'limousine-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      IF @lock < 0 THROW 50001, 'Could not reserve a job code', 1;
    `);
    const issued = (await new sql.Request(tx).query<{ notes: string | null }>(`SELECT notes FROM bookings WHERE notes LIKE N'%Job code: ______%'`))
      .recordset.flatMap((r) => jobCodeOf(r.notes) ?? []);
    const today = new Date();
    const todayYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore' }).format(today);
    const prefix = limousineJobIdDatePrefix(today);

    const summary: string[] = [];
    if (CONTRACT) summary.push(await addContract(tx, accounts, vehicleTypes));
    // In --from..--to, or ~2 weeks back to ~4 weeks ahead with a cluster this week.
    const pickDate = (i: number) => FROM && TO ? shiftYmd(FROM, int(0, daysBetween(FROM, TO))) : shiftYmd(todayYmd, i < 10 ? int(-3, 4) : int(-14, 28));
    for (let i = 0; i < LIMO_COUNT; i++) {
      const acct = accounts[i % accounts.length];
      const date = pickDate(i);
      const disposal = chance(0.35);
      const start = int(6 * 4, 21 * 4) * 15; // 06:00–21:00, quarter hours

      // Booked by: the account's own contact ("old" name) or a new person.
      const ownContact = chance(0.45);
      const bookerName = ownContact ? `${acct.first_name} ${acct.last_name}`.trim() : personName();
      const domain = `${acct.company_name.toLowerCase().replace(/[^a-z]+/g, '')}.example`;
      const passengerName = personName();
      const account: NewJobAccount = {
        ...emptyNewJobAccount(),
        account: { id: acct.id, name: acct.account_code },
        bookedBy: { name: bookerName, phone: ownContact && acct.office_phone ? acct.office_phone : phone(), email: ownContact && acct.account_email ? acct.account_email : emailOf(bookerName, domain) },
        passenger: { name: passengerName, phone: phone().replace(/\s/g, ''), email: chance(0.5) ? emailOf(passengerName, 'guest.example') : '' },
        poClientRef: chance(0.85) ? `${pick(['PO', 'REF', 'CR'])}-${int(2026, 2027)}-${String(int(1, 99999)).padStart(5, '0')}` : '',
      };

      // Assignment: In-House (driver + car), Farm-Out (subcon), or still unassigned.
      const roll = rand();
      const [car, carType] = pick(cars);
      if (roll < 0.45) {
        Object.assign(account, { assignmentType: 'IN_HOUSE', driver: pick(driverPool), car, vehicleType: carType });
        if (date < todayYmd && chance(0.6)) { const s = int(20000, 180000); Object.assign(account, { startMileage: String(s), endMileage: String(s + int(15, 220)) }); }
      } else if (roll < 0.7 && subcons.length) {
        Object.assign(account, { assignmentType: 'FARM_OUT', subcon: pick(subcons), vehicleType: vehicleTypes.length ? pick(vehicleTypes) : carType });
      } else {
        Object.assign(account, { assignmentType: 'IN_HOUSE', vehicleType: chance(0.5) ? carType : '' });
      }

      let steps: RouteStep[];
      if (disposal) {
        const hours = int(3, 10);
        const end = start + hours * 60; // may run past midnight
        steps = [step('Pickup', date, start, null), ...(chance(0.5) ? [step('Stop', date, start + 90, null)] : []), step('Drop-off', date, start + 60, end)];
        // A Disposal's last step carries the DO time; its PU time anchors the date roll.
        steps[steps.length - 1].pickupTime = hhmm(start);
      } else {
        const airportLeg = chance(0.45);
        const duration = int(25, 75);
        const flight = `${pick(FLIGHT_PREFIXES)}${int(10, 999)}`;
        const airport = { locationType: 'Airport' as const, airportName: pick(AIRPORTS), flight, description: '', street: '', postal: '', eta: hhmm(start - 20) };
        const fromAirport = airportLeg && chance(0.5);
        steps = [
          step('Pickup', date, start, null, fromAirport ? airport : {}),
          ...(chance(0.2) ? [step('Stop', date, start + 15, null)] : []),
          step('Drop-off', date, start, chance(0.75) ? start + duration : null, airportLeg && !fromAirport ? airport : {}),
        ];
      }

      const items = { ...noAdditionalItems, boosterSeats: chance(0.15) ? 1 : 0, babySeats: chance(0.1) ? 1 : 0, outsideCity: chance(0.15) };
      const built = buildNewJob(account, { serviceType: disposal ? 'Disposal' : 'Transfer', steps }, items, { otherNotes: `${pick(JOB_NOTES)}\n${DEMO_NOTE} ${BATCH_NOTE}` });
      if (!built.ok) throw new Error(`Job ${i + 1} did not build: ${built.errors.join('; ')}`);
      const body = built.body as unknown as LimousineHeaderFields & { customerName: string; customerCode: string; pickupDate: string; dropoffDate?: string; notes?: string; vehicleName?: string; jobType?: string };

      const jobCode = nextLimousineJobId(prefix, issued);
      issued.push(jobCode);
      const notes = composeBookingNotes([formatJobCodeLine(jobCode), ...limousineHeaderLines(body)], body.notes);
      const parsed = parseLimousineNotes(notes);
      const endDate = disposal ? body.dropoffDate! : (body.dropoffTime && parsed.pickupTime ? transferDropoffDate(date, parsed.pickupTime, body.dropoffTime) : date);
      await new sql.Request(tx)
        .input('assetnum', sql.VarChar(50), body.jobType === 'IN_HOUSE' && body.vehicleName ? body.vehicleName : '')
        .input('customer_name', sql.VarChar(200), body.customerName)
        .input('customer_code', sql.VarChar(50), body.customerCode)
        .input('start_date', sql.Date, new Date(`${date}T00:00:00Z`))
        .input('end_date', sql.Date, new Date(`${endDate}T00:00:00Z`))
        .input('notes', sql.NVarChar, notes)
        .query(`
          INSERT INTO bookings (id, assetnum, customer_name, customer_code, start_date, end_date, status, notes, created_at)
          VALUES (NEWID(), @assetnum, @customer_name, @customer_code, @start_date, @end_date, 'PENDING', @notes, GETDATE())
        `);
      const who = account.assignmentType === 'FARM_OUT' ? `Farm-Out ${account.subcon?.name}` : account.driver ? `${account.driver} / ${account.car}` : 'Unassigned';
      summary.push(`  #${jobCode}  ${acct.account_code}  ${date} ${parsed.pickupTime}${parsed.dropoffTime ? `–${parsed.dropoffTime}` : ''}  ${disposal ? 'Disposal' : 'Transfer'}  ${who}  · booked by ${bookerName}${ownContact ? ' (account contact)' : ''}`);
    }

    if (CHAUFFEUR_COUNT > 0) summary.push(...await addChauffeurJobs(tx, accounts, driverPool, pickDate));

    console.log(summary.join('\n'));
    if (APPLY) { await tx.commit(); console.log(`Applied: ${LIMO_COUNT} Limousine and ${CHAUFFEUR_COUNT} Chauffeur demo jobs created.`); }
    else { await tx.rollback(); console.log(`Dry run: rolled back — nothing saved. Re-run with --apply to create them.`); }
  } catch (error) {
    await tx.rollback().catch(() => undefined);
    throw error;
  } finally {
    await pool.close();
  }
}

const CHAUFFEUR_LOCATIONS = ['Marina Bay Sands — roadshow', 'Changi Business Park client visits', 'Jurong Island plant tour', 'Orchard Road shopping day', 'Sentosa resort — family outing', 'CBD meetings, multiple stops', 'Tuas port inspection'];

/** Chauffeur jobs like POST /api/chauffeur-jobs: C + today's DDMMYY + running no., under the same lock.
 *  8–12 hour days (some past midnight); some without a driver; ~1 in 8 entering Malaysia. */
async function addChauffeurJobs(tx: sql.Transaction, accounts: Account[], drivers: string[], pickDate: (i: number) => string): Promise<string[]> {
  await new sql.Request(tx).query(`
    DECLARE @lock INT;
    EXEC @lock = sp_getapplock @Resource = 'chauffeur-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
    IF @lock < 0 THROW 50001, 'Could not reserve a job code', 1;
  `);
  const prefix = `${CHAUFFEUR_CODE_PREFIX}${jobCodeDatePrefix(new Date())}`;
  const issued = (await new sql.Request(tx).input('like', sql.NVarChar(20), `${prefix}%`)
    .query<{ job_code: string }>('SELECT job_code FROM dbo.fc_chauffeur_jobs WHERE job_code LIKE @like')).recordset.map((r) => r.job_code);
  const hm = (min: number) => `${hhmm(min).slice(0, 2)}:${hhmm(min).slice(2)}`;
  const lines: string[] = [];
  for (let i = 0; i < CHAUFFEUR_COUNT; i++) {
    const acct = accounts[(i + 1) % accounts.length];
    const date = pickDate(i + 10);
    const start = int(6 * 4, 18 * 4) * 15;
    const end = (start + int(8 * 4, 12 * 4) * 15) % (24 * 60);
    const driver = chance(0.75) ? pick(drivers) : '';
    const malaysia = chance(0.12);
    const jobCode = nextJobCode(prefix, issued);
    issued.push(jobCode);
    await new sql.Request(tx)
      .input('job_code', sql.NVarChar(12), jobCode)
      .input('account_id', sql.NVarChar(50), acct.id)
      .input('account_name', sql.NVarChar(200), acct.account_code)
      .input('customer_name', sql.NVarChar(200), personName())
      .input('customer_phone', sql.NVarChar(30), phone().replace(/\s/g, ''))
      .input('job_date', sql.VarChar(10), date)
      .input('start_time', sql.Char(5), hm(start))
      .input('end_time', sql.Char(5), hm(end))
      .input('driver_name', sql.NVarChar(200), driver || null)
      .input('location', sql.NVarChar(300), malaysia ? 'Johor Bahru day trip' : pick(CHAUFFEUR_LOCATIONS))
      .input('entering_malaysia', sql.Bit, malaysia)
      .input('notes', sql.NVarChar(2000), `${pick(JOB_NOTES)}\n${DEMO_NOTE} ${BATCH_NOTE}`)
      .query(`
        INSERT INTO dbo.fc_chauffeur_jobs (job_code, account_id, account_name, customer_name, customer_phone,
          job_date, start_time, end_time, driver_name, location, entering_malaysia, notes)
        VALUES (@job_code, @account_id, @account_name, @customer_name, @customer_phone,
          CONVERT(date, @job_date, 23), @start_time, @end_time, @driver_name, @location, @entering_malaysia, @notes)
      `);
    lines.push(`  #${jobCode}  ${acct.account_code}  ${date} ${hm(start)}–${hm(end)}  Chauffeur  ${driver || 'Unassigned'}${malaysia ? '  · Entering Malaysia' : ''}`);
  }
  return lines;
}

/** A Master contract for --contract CODE:FROM:TO — every Vehicle Type priced, peak +25%, chauffeur hourly rates. */
async function addContract(tx: sql.Transaction, accounts: Account[], vehicleTypes: string[]): Promise<string> {
  const [code, from, to] = CONTRACT!.split(':');
  const acct = accounts.find((a) => a.account_code === code);
  if (!acct || !YMD.test(from ?? '') || !YMD.test(to ?? '') || to < from) throw new Error(`Bad --contract ${CONTRACT}`);
  const overlap = await new sql.Request(tx).input('account_id', sql.UniqueIdentifier, acct.id).input('from', sql.Date, from).input('to', sql.Date, to)
    .query<{ n: number }>('SELECT COUNT(*) AS n FROM dbo.fc_limousine_account_master_rates WHERE account_id = @account_id AND effective_from <= @to AND (effective_to IS NULL OR effective_to >= @from)');
  if (overlap.recordset[0].n > 0) return `  Master contract ${code} ${from} to ${to}: skipped — overlaps an existing period.`;
  const money = (n: number) => n.toFixed(2);
  const row = (vehicleType: string): AccountMasterRateRow => {
    const base = 60 + vehicleType.length * 7 + int(0, 8) * 5; // varies by type, stable per seed
    const values: RateValues = {
      ...emptyRateValues(),
      transferAirportRate: money(base + 15), transferRate: money(base), disposalHourlyRate: money(base - 10),
      minDisposalHours: '3', midnightSurcharge: money(25), extraStopRate: money(15),
    };
    return { vehicleType, values };
  };
  const rates = emptyAccountMasterRateValues();
  rates.standard = vehicleTypes.map(row);
  rates.peak = rates.standard.map((r) => ({
    vehicleType: r.vehicleType,
    values: Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k, k === 'minDisposalHours' || !v ? v : money(Number(v) * 1.25)])) as RateValues,
  }));
  const hourly = { CHAUFFEUR_DAY: '55.00', CHAUFFEUR_NIGHT: '70.00', CHAUFFEUR_WEEKEND_PH: '65.00' };
  for (const f of CHAUFFEUR_RATE_FIELDS) rates.chauffeur[f.key] = hourly[f.key];
  const inserted = await new sql.Request(tx).input('account_id', sql.UniqueIdentifier, acct.id).input('from', sql.Date, from).input('to', sql.Date, to)
    .query<{ id: string }>('INSERT INTO dbo.fc_limousine_account_master_rates (account_id, effective_from, effective_to) OUTPUT INSERTED.id VALUES (@account_id, @from, @to)');
  await replaceAccountMasterRateValues(tx, inserted.recordset[0].id, rates);
  return `  Master contract ${code} ${from} to ${to}: ${vehicleTypes.length} vehicle types (standard + peak), chauffeur $55/$70/$65 per hour.`;
}

run().catch((error) => { console.error(error); process.exit(1); });
