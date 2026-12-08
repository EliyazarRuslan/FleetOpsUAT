import { getReadPool, sql } from '@/lib/db';
import { rolesOf, type AuthUser } from '@/types/auth';
import { canCreateInModule } from '@/server/fieldPermissions';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import { vehicleAccidentHold } from '@/server/accidents/bookingHold';
import { preOpenStatus } from '@/server/preopen/guard';
import { getEffectiveSlotLimits } from '@/server/detailing/slotCapacity';
import { isPastCutoff } from '@/server/detailing/slotCutoff';
import { dispatchedJobPlates } from '@/lib/accidents/dispatchPlates';
import { openRentalDeliveryPlate } from '@/lib/preopen/deliveryPlate';
import { isPreopenClear, type PreopenKind } from '@/lib/preopen/guard';
import { earlyJobIneligibleReason } from '@/lib/claims/earlyJobMachine';
import { JOB_TIME_OPTIONS } from '@/app/(dashboard)/command-center/_lib/constants';
import { todaySg } from '@/lib/sgTime';
import {
  laneFromWords,
  matchListItem,
  missingRequired,
  slotForTime,
  type DraftLane,
  type DraftStatus,
  type JobDraftResult,
  type JobDraftRow,
} from '@/lib/aiJobs/draftRules';
import { parseDraftInput, type DraftInputRow } from './draftInput';

const NO_PERMISSION = 'You do not have permission to create Command Center jobs.';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date in YYYY-MM-DD (rejects 2026-02-31). */
function validDate(raw: string | undefined): string {
  if (!raw || !ISO_DATE.test(raw)) return '';
  const d = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === raw ? raw : '';
}

type Pool = Awaited<ReturnType<typeof getReadPool>>;

interface FleetFacts {
  model: string;
  company: string;
  cce: string;
}

interface Lookups {
  fleet: Map<string, FleetFacts>;
  detailingTypes: string[];
  recoveryTypes: string[];
  workshops: string[];
  /** `${plate}|${date}` → lanes of open (not completed/cancelled) jobs. */
  openJobs: Map<string, string[]>;
  /** Plates with an open Wait List job (any date — the Wait List is cross-day). */
  waitlist: Set<string>;
  /** `${date}|${slot}` → non-cancelled job count. */
  slotCounts: Map<string, number>;
  slotLimits: Record<string, number>;
}

const str = (v: unknown): string => (v == null ? '' : String(v).trim());
const plateOf = (raw: string): string => raw.toUpperCase().replace(/\s+/g, '');

/** `@p0, @p1…` bound on `req` for every value. */
function bindList(req: ReturnType<Pool['request']>, prefix: string, values: string[]): string {
  return values
    .map((v, i) => {
      req.input(`${prefix}${i}`, sql.NVarChar(50), v);
      return `@${prefix}${i}`;
    })
    .join(', ');
}

async function loadFleet(pool: Pool, plates: string[]): Promise<Map<string, FleetFacts>> {
  const map = new Map<string, FleetFacts>();
  if (plates.length === 0) return map;
  const req = pool.request();
  const list = bindList(req, 'pl', plates);
  const res = await req.query(`
    SELECT vehicle_no, model, customer_name, cce_customer
    FROM fc_fleet_listing
    WHERE UPPER(LTRIM(RTRIM(vehicle_no))) IN (${list})`);
  for (const r of res.recordset as Record<string, unknown>[]) {
    const customer = str(r.customer_name);
    map.set(plateOf(str(r.vehicle_no)), {
      model: str(r.model),
      company: customer.toUpperCase() === 'IDLE' ? '' : customer,
      cce: str(r.cce_customer),
    });
  }
  return map;
}

async function loadOpenJobs(pool: Pool, plates: string[], dates: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (plates.length === 0 || dates.length === 0) return map;
  const req = pool.request();
  const plateList = bindList(req, 'pl', plates);
  const dateList = bindList(req, 'dt', dates);
  const res = await req.query(`
    SELECT UPPER(LTRIM(RTRIM(vehicle_number))) AS plate, CONVERT(varchar(10), job_date, 23) AS d, time_slot
    FROM fc_detailing_jobs
    WHERE UPPER(LTRIM(RTRIM(vehicle_number))) IN (${plateList})
      AND job_date IN (${dateList})
      AND time_slot <> 'WAITLIST'
      AND (status IS NULL OR status NOT IN ('COMPLETED', 'CANCELLED'))`);
  for (const r of res.recordset as Record<string, unknown>[]) {
    const key = `${plateOf(str(r.plate))}|${str(r.d)}`;
    map.set(key, [...(map.get(key) ?? []), str(r.time_slot)]);
  }
  return map;
}

async function loadWaitlist(pool: Pool, plates: string[]): Promise<Set<string>> {
  if (plates.length === 0) return new Set();
  const req = pool.request();
  const plateList = bindList(req, 'pl', plates);
  const res = await req.query(`
    SELECT DISTINCT UPPER(LTRIM(RTRIM(vehicle_number))) AS plate
    FROM fc_detailing_jobs
    WHERE UPPER(LTRIM(RTRIM(vehicle_number))) IN (${plateList})
      AND time_slot = 'WAITLIST'
      AND (status IS NULL OR status NOT IN ('COMPLETED', 'CANCELLED'))`);
  return new Set((res.recordset as Record<string, unknown>[]).map((r) => plateOf(str(r.plate))));
}

async function loadSlotCounts(pool: Pool, dates: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (dates.length === 0) return map;
  const req = pool.request();
  const dateList = bindList(req, 'dt', dates);
  const res = await req.query(`
    SELECT CONVERT(varchar(10), job_date, 23) AS d, time_slot, COUNT(*) AS cnt
    FROM fc_detailing_jobs
    WHERE job_date IN (${dateList}) AND (status IS NULL OR status <> 'CANCELLED')
    GROUP BY CONVERT(varchar(10), job_date, 23), time_slot`);
  for (const r of res.recordset as Record<string, unknown>[]) {
    map.set(`${str(r.d)}|${str(r.time_slot)}`, Number(r.cnt) || 0);
  }
  return map;
}

async function loadLists(pool: Pool): Promise<Pick<Lookups, 'detailingTypes' | 'recoveryTypes' | 'workshops'>> {
  const [types, shops] = await Promise.all([
    pool.request().query(`SELECT label, category FROM fc_job_types WHERE category IN ('DETAILING', 'RECOVERY')`),
    pool.request().query(`SELECT label FROM fc_workshops WHERE status = 'ACTIVE'`),
  ]);
  const typeRows = types.recordset as Record<string, unknown>[];
  return {
    detailingTypes: typeRows.filter((r) => str(r.category) === 'DETAILING').map((r) => str(r.label)),
    recoveryTypes: typeRows.filter((r) => str(r.category) === 'RECOVERY').map((r) => str(r.label)),
    workshops: (shops.recordset as Record<string, unknown>[]).map((r) => str(r.label)),
  };
}

async function loadLookups(input: DraftInputRow[]): Promise<Lookups> {
  const plates = [...new Set(input.map((r) => plateOf(r.plate)).filter(Boolean))];
  const dates = [...new Set(input.map((r) => validDate(r.date)).filter(Boolean))];
  const pool = await getReadPool();
  const [fleet, lists, openJobs, waitlist, slotCounts, slotLimits] = await Promise.all([
    loadFleet(pool, plates),
    loadLists(pool),
    loadOpenJobs(pool, plates, dates),
    loadWaitlist(pool, plates),
    loadSlotCounts(pool, dates),
    getEffectiveSlotLimits(),
  ]);
  return { fleet, ...lists, openJobs, waitlist, slotCounts, slotLimits };
}

/**
 * Lane and Job Time for one row (see spec: named lane wins; else time band;
 * else 09:30). A lane word that is neither a lane nor a job-type label is not
 * guessed: the row asks for the time slot.
 */
function laneAndTime(row: DraftInputRow, look: Lookups): { lane: DraftLane | ''; jobTime: string; badTime: boolean; unknownLane: string } {
  const time = row.time ?? '';
  const jobTime = JOB_TIME_OPTIONS.includes(time) ? time : '';
  const badTime = time !== '' && jobTime === '';
  const words = row.lane ?? '';
  const named = laneFromWords(words);
  const isScopeWord = matchListItem(words, [...look.detailingTypes, ...look.recoveryTypes]) !== null;
  if (words && !named && !isScopeWord) return { lane: '', jobTime, badTime, unknownLane: words };
  const lane = named ?? (jobTime ? slotForTime(jobTime) : '0930');
  return { lane, jobTime, badTime, unknownLane: '' };
}

/** Base row from the input + fleet autofill + list matching; status/notes filled later. */
function baseRow(row: DraftInputRow, index: number, look: Lookups): JobDraftRow {
  const vehicleNumber = plateOf(row.plate);
  const fleet = look.fleet.get(vehicleNumber);
  const { lane, jobTime, badTime, unknownLane } = laneAndTime(row, look);
  const scopeList = lane === 'BREAKDOWN' ? look.recoveryTypes : look.detailingTypes;
  const scope = matchListItem(row.scope ?? '', scopeList) ?? '';
  const workshop = matchListItem(row.workshop ?? '', look.workshops) ?? '';
  const date = validDate(row.date);
  const replacementDecision = row.replacement === 'yes' ? 'NEEDED' : row.replacement === 'no' ? 'NONE' : '';
  const draft: JobDraftRow = {
    key: `r${index}`,
    vehicleNumber,
    date,
    timeSlot: lane,
    jobTime,
    workshop,
    scope,
    replacementDecision,
    replacementVehicleModel: row.replacementModel ?? '',
    rplVehLocation: row.replacementLocation ?? '',
    username: row.customerName ?? '',
    userEmail: row.userEmail ?? '',
    remarks: row.remarks ?? '',
    vehicleModel: fleet?.model ?? '',
    company: fleet?.company ?? '',
    jobPic: lane === 'BREAKDOWN' ? '' : (fleet?.cce ?? ''),
    earlyJob: Boolean(lane) && Boolean(jobTime) && earlyJobIneligibleReason({ jobTime, timeSlot: lane, status: 'PENDING' }) === null,
    status: 'ready',
    missing: [],
    notes: unknownLane ? [`Did not understand the slot "${unknownLane}" — pick a time slot`] : [],
  };
  const missing = missingRequired(draft);
  if (badTime) missing.push('Job time');
  if (row.scope && !scope) missing.push('Job scope');
  if (row.workshop && !workshop) missing.push('Workshop');
  return { ...draft, missing };
}

interface Finding {
  status: DraftStatus;
  note: string;
}

async function accidentFindings(row: JobDraftRow): Promise<Finding[]> {
  if (!accidentSasEnabled()) return [];
  const plates = dispatchedJobPlates(row.timeSlot, { vehicleNumber: row.vehicleNumber });
  const holds = await Promise.all(plates.map((plate) => vehicleAccidentHold(plate)));
  return holds.flatMap((hold, i): Finding[] => {
    if (hold.level === 'BLOCK') return [{ status: 'override', note: `${plates[i]} is on accident hold — use Edit to override with a reason` }];
    if (hold.level === 'WARN') return [{ status: 'ready', note: `${plates[i]} has an open accident case` }];
    return [];
  });
}

async function preOpenFindings(row: JobDraftRow): Promise<Finding[]> {
  const delivery = openRentalDeliveryPlate(row.timeSlot, { vehicleNumber: row.vehicleNumber });
  if (!delivery) return [];
  const pre = (await preOpenStatus(delivery)) as { kind: PreopenKind; mode: string | null } | null;
  if (!pre || isPreopenClear(pre.kind) || pre.mode === 'warn') return [];
  return [{ status: 'override', note: `${delivery} has no valid pre-open QC sign-off — use Edit to override with a reason` }];
}

/** Accident-hold and pre-open checks; only for plates found in the fleet master (unknown plates are already blocked). */
async function holdFindings(row: JobDraftRow, look: Lookups): Promise<Finding[]> {
  if (!look.fleet.has(row.vehicleNumber)) return [];
  const [accident, preOpen] = await Promise.all([accidentFindings(row), preOpenFindings(row)]);
  return [...accident, ...preOpen];
}

/** What earlier rows of the same message already claim (row order matters). */
interface BatchSoFar {
  seen: Set<string>;
  /** `${date}|${slot}` → rows of this message already going there. */
  slots: Map<string, number>;
}

function slotFindings(row: JobDraftRow, look: Lookups, batch: BatchSoFar): Finding[] {
  if (!row.timeSlot) return [];
  const slotKey = `${row.date}|${row.timeSlot}`;
  const earlier = batch.slots.get(slotKey) ?? 0;
  batch.slots.set(slotKey, earlier + 1);
  const limit = look.slotLimits[row.timeSlot];
  const count = (look.slotCounts.get(slotKey) ?? 0) + earlier;
  if (isPastCutoff(row.timeSlot, row.date) || (limit && count >= limit)) {
    return [{ status: 'warn', note: 'Slot full or past cut-off — may go to Wait List' }];
  }
  return [];
}

function checkFindings(row: JobDraftRow, look: Lookups, batch: BatchSoFar): Finding[] {
  const out: Finding[] = [];
  if (row.vehicleNumber && !look.fleet.has(row.vehicleNumber)) {
    out.push({ status: 'blocked', note: `${row.vehicleNumber} is not in the fleet master — check the plate` });
  }
  if (!row.vehicleNumber || !row.date) return out;
  if (row.date < todaySg()) out.push({ status: 'warn', note: `${row.date} is in the past` });
  const key = `${row.vehicleNumber}|${row.date}`;
  const waitlist = row.timeSlot === 'WAITLIST';
  if (waitlist && look.waitlist.has(row.vehicleNumber)) {
    out.push({ status: 'warn', note: `${row.vehicleNumber} is already on the Wait List` });
  }
  const open = look.openJobs.get(key) ?? [];
  if (open.length > 0) {
    out.push(
      waitlist
        ? { status: 'warn', note: `${row.vehicleNumber} already has an open job on ${row.date}` }
        : { status: 'blocked', note: `${row.vehicleNumber} already has a job on ${row.date} (slot ${open[0]})` },
    );
  }
  if (!waitlist && batch.seen.has(key)) {
    out.push({ status: 'blocked', note: `${row.vehicleNumber} is listed twice for ${row.date} in this message` });
  }
  if (!waitlist) batch.seen.add(key);
  return [...out, ...slotFindings(row, look, batch)];
}

const RANK: Record<DraftStatus, number> = { blocked: 4, override: 3, needs: 2, warn: 1, ready: 0 };

function settle(row: JobDraftRow, findings: Finding[]): JobDraftRow {
  const statuses: DraftStatus[] = [...findings.map((f) => f.status), row.missing.length > 0 ? 'needs' : 'ready'];
  const status = statuses.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ready' as DraftStatus);
  return { ...row, status, notes: [...row.notes, ...findings.map((f) => f.note)] };
}

/**
 * The assistant's draft_jobs tool: resolve the rows the model extracted into
 * preview rows (autofill, list matching, time → slot, read-only pre-checks).
 * Never writes — the user's Create on the card posts each row to
 * POST /api/detailing, which enforces every rule again.
 */
export async function draftJobs(user: AuthUser, raw: unknown): Promise<JobDraftResult | { error: string }> {
  if (!(await canCreateInModule(rolesOf(user), 'detailing'))) return { error: NO_PERMISSION };
  const parsed = parseDraftInput(raw);
  if (!parsed.ok) return { error: parsed.error };

  const look = await loadLookups(parsed.rows);
  const base = parsed.rows.map((input, i) => baseRow(input, i, look));
  // In row order: a plate+date listed twice blocks the later row.
  const batch: BatchSoFar = { seen: new Set(), slots: new Map() };
  const checks = base.map((row) => checkFindings(row, look, batch));
  const holds = await Promise.all(base.map((row) => holdFindings(row, look)));
  return { rows: base.map((row, i) => settle(row, [...checks[i], ...holds[i]])) };
}
