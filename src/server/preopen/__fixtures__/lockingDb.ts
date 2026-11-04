/**
 * In-memory stand-in for '@/lib/db' that models SQL Server locking for the
 * pre-open concurrency tests (plan Task 5.2), in the spirit of the accident
 * incident-number test:
 *   vi.mock('@/lib/db', async () => (await import('./__fixtures__/lockingDb')).dbModule);
 *
 * - A lock is held from the statement that takes it until commit / rollback
 *   (UPDLOCK + HOLDLOCK, and the X lock of an UPDATE / INSERT). A transaction
 *   that needs a lock another holds queues on it. A wait that would close a
 *   cycle fails as deadlock victim 1205 (counted in `fake.deadlocks`).
 * - Lock keys: `counter`, `plate:<plate>` (the HOLDLOCK range on
 *   IX_fc_preopen_checks_plate; it also takes every check row of the plate,
 *   and an INSERT of a check for the plate needs it) and `check:<id>`.
 * - An UPDATE of a check takes `check:<id>` (the clustered key) and, when it
 *   sets a column of IX_fc_preopen_checks_plate (status, qc_signed_at,
 *   consumed_at are INCLUDEd), then `plate:<plate>` too (the X lock on the
 *   row's index key), so an UPDATE by a writer that locked only the row races
 *   a plate-range scan in the order SQL Server would deadlock on.
 * - The locked header read (rows.readHeader with `lock`) takes the plate
 *   range first when its SQL locks it (`@lock_plate`), then `check:<id>`.
 * - Writes stay private to their transaction until commit (readers outside
 *   see the last committed row); a rollback discards them.
 * - A pool request (no transaction) is an autocommit statement.
 *
 * Only the SQL the pre-open services issue is understood; anything else is
 * recorded in `fake.unhandled` and fails, so a test cannot pass by accident.
 */
type Row = Record<string, unknown>;

interface Versioned { committed: Row | null; pending: { tx: Tx; data: Row | null } | null }

class Tx {
  readonly locks = new Set<string>();
  readonly touched = new Set<Versioned>();
  waitingFor: string | null = null;
}

const tables = { counter: new Map<string, Versioned>(), checks: new Map<string, Versioned>(), actions: new Map<string, Versioned>(), events: new Map<string, Versioned>() };
type TableName = keyof typeof tables;

export interface RentalEvent { plate: string; type: string; bookingId: string | null; at: Date }
type Hook = { re: RegExp; run: (inputs: Row) => Promise<void> | void };

export const fake = {
  deadlocks: 0,
  commits: 0,
  rollbacks: 0,
  open: new Set<Tx>(),
  unhandled: [] as string[],
  hooks: [] as Hook[],
  rentalEvents: [] as RentalEvent[],
  clock: 0,
  version: 0x10000,
  eventSeq: 0,
};

const owners = new Map<string, Tx>();
const queues = new Map<string, Array<() => void>>();

export const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim();
export const now = (): Date => new Date(Date.UTC(2026, 10, 5, 2, 0, 0) + ++fake.clock * 1000);
const nextVersion = (): string => `0x${(++fake.version).toString(16).toUpperCase().padStart(16, '0')}`;

export function resetLockingDb(): void {
  Object.values(tables).forEach((t) => t.clear());
  owners.clear();
  queues.clear();
  Object.assign(fake, { deadlocks: 0, commits: 0, rollbacks: 0, clock: 0, version: 0x10000, eventSeq: 0 });
  fake.open.clear();
  fake.unhandled.length = 0;
  fake.hooks.length = 0;
  fake.rentalEvents.length = 0;
}

export function sqlError(number: number, message = `SQL error ${number}`): Error {
  return Object.assign(new Error(message), { number });
}

// ---------------------------------------------------------------- locks

function wouldDeadlock(tx: Tx, owner: Tx): boolean {
  const seen = new Set<Tx>();
  for (let cur: Tx | undefined = owner; cur && !seen.has(cur); cur = cur.waitingFor ? owners.get(cur.waitingFor) : undefined) {
    if (cur === tx) return true;
    seen.add(cur);
  }
  return false;
}

async function acquire(tx: Tx, key: string): Promise<void> {
  for (;;) {
    const owner = owners.get(key);
    if (!owner || owner === tx) {
      owners.set(key, tx);
      tx.locks.add(key);
      return;
    }
    if (wouldDeadlock(tx, owner)) {
      fake.deadlocks++;
      throw sqlError(1205, `deadlock on ${key}`);
    }
    tx.waitingFor = key;
    await new Promise<void>((resolve) => queues.set(key, [...(queues.get(key) ?? []), resolve]));
    tx.waitingFor = null;
  }
}

function end(tx: Tx, commit: boolean): void {
  tx.touched.forEach((v) => {
    if (commit && v.pending) v.committed = v.pending.data;
    v.pending = null;
  });
  tx.locks.forEach((key) => {
    owners.delete(key);
    const waiting = queues.get(key) ?? [];
    queues.delete(key);
    waiting.forEach((wake) => wake());
  });
  fake.open.delete(tx);
}

/** True while some transaction holds `key`. */
export const isLocked = (key: string): boolean => owners.has(key);

/** True while some transaction is queued on `key`. */
export const isWaitingOn = (key: string): boolean => [...fake.open].some((tx) => tx.waitingFor === key);

/** Deterministic wait: yield to the event loop until `cond` holds (fails after 5000 turns). */
export async function until(cond: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 5000; i++) {
    if (cond()) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error(`lockingDb: timed out waiting for ${what}`);
}

/** Block the first `n` statements matching `re` until all `n` have arrived. */
export function barrier(re: RegExp, n: number): void {
  let arrived = 0;
  let open!: () => void;
  const gate = new Promise<void>((r) => { open = r; });
  const hook: Hook = {
    re,
    run: async () => {
      if (arrived >= n) return;
      arrived++;
      if (arrived === n) {
        fake.hooks.splice(fake.hooks.indexOf(hook), 1);
        open();
      }
      await gate;
    },
  };
  fake.hooks.push(hook);
}

/** Run `run` once, before the first statement matching `re`. */
export function before(re: RegExp, run: () => Promise<void> | void): void {
  const hook: Hook = { re, run: async () => { fake.hooks.splice(fake.hooks.indexOf(hook), 1); await run(); } };
  fake.hooks.push(hook);
}

// ---------------------------------------------------------------- rows

function visible(v: Versioned, tx: Tx): Row | null {
  return v.pending && v.pending.tx === tx ? v.pending.data : v.committed;
}

const all = (table: TableName, tx: Tx): Row[] =>
  [...tables[table].values()].map((v) => visible(v, tx)).filter((r): r is Row => r !== null);

function write(table: TableName, tx: Tx, id: string, data: Row): void {
  const v = tables[table].get(id) ?? { committed: null, pending: null };
  tables[table].set(id, v);
  v.pending = { tx, data };
  tx.touched.add(v);
}

/** Seed a committed row (test setup). */
export function seed(table: TableName, row: Row): void {
  tables[table].set(String(row.id), { committed: { ...row }, pending: null });
}

/** Committed rows of a table (assertions). */
export const committed = (table: TableName): Row[] =>
  [...tables[table].values()].map((v) => v.committed).filter((r): r is Row => r !== null);

export const committedCounter = (): number => Number(tables.counter.get('2026')?.committed?.last_no ?? 0);

const time = (v: unknown): number => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());
const newestFirst = (a: Row, b: Row): number =>
  time(b.submitted_at) - time(a.submitted_at) || time(b.created_at) - time(a.created_at);

async function lockPlate(tx: Tx, plate: unknown): Promise<Row[]> {
  await acquire(tx, `plate:${String(plate)}`);
  const rows = all('checks', tx).filter((r) => r.vehicle_number === plate);
  for (const r of rows) await acquire(tx, `check:${String(r.id)}`);
  return rows;
}

// ---------------------------------------------------------------- tiny SQL evaluator (SET / WHERE of the services' UPDATEs)

const quoted = (list: string): string[] => [...list.matchAll(/'([^']*)'|@(\w+)/g)].map((m) => m[1] ?? `@${m[2]}`);

function value(expr: string, row: Row, inputs: Row): unknown {
  const e = expr.trim();
  if (e === 'GETDATE()') return now();
  if (e === 'NULL') return null;
  if (e.startsWith("'")) return e.slice(1, -1);
  if (e.startsWith('@')) return inputs[e.slice(1)];
  const flag = /^CASE WHEN @(\w+) = 1 THEN (.+) ELSE (.+) END$/.exec(e);
  if (flag) return value(Number(inputs[flag[1]]) === 1 || inputs[flag[1]] === true ? flag[2] : flag[3], row, inputs);
  const self = /^CASE WHEN (\w+) = '(\w+)' THEN '(\w+)' ELSE \1 END$/.exec(e);
  if (self) return row[self[1]] === self[2] ? self[3] : row[self[1]];
  if (/^[a-z_]+$/.test(e)) return row[e];
  throw new Error(`lockingDb: unhandled SET value ${e}`);
}

function term(t: string, row: Row, inputs: Row): boolean {
  const s = t.trim().replace(/\bc\./g, '');
  let m: RegExpExecArray | null;
  if ((m = /^(\w+) IS NULL$/.exec(s))) return row[m[1]] == null;
  if ((m = /^(\w+) IS NOT NULL$/.exec(s))) return row[m[1]] != null;
  if ((m = /^(\w+) IN \(([^)]*)\)$/.exec(s))) {
    const col = m[1];
    return quoted(m[2]).map((x) => (x.startsWith('@') ? inputs[x.slice(1)] : x)).includes(row[col]);
  }
  if ((m = /^(\w+) (=|<>|<=|>) (.+)$/.exec(s))) {
    const [l, r] = [row[m[1]], value(m[3], row, inputs)];
    if (m[2] === '=') return l === r;
    if (m[2] === '<>') return l !== r;
    return m[2] === '<=' ? time(l) <= time(r) : time(l) > time(r);
  }
  throw new Error(`lockingDb: unhandled WHERE term ${s}`);
}

const matches = (where: string, row: Row, inputs: Row): boolean => where.split(' AND ').every((t) => term(t, row, inputs));

function applySet(set: string, row: Row, inputs: Row, table: TableName): Row {
  const next = set.split(/, (?=\w+ = )/).reduce<Row>((acc, a) => {
    const [col, ...rest] = a.split(' = ');
    return { ...acc, [col.trim()]: value(rest.join(' = '), row, inputs) };
  }, { ...row });
  return table === 'checks' ? { ...next, row_version: nextVersion() } : next;
}

// ---------------------------------------------------------------- statements

type Handler = (tx: Tx, inputs: Row, text: string) => Promise<Row[]>;

/** SET of a column stored in IX_fc_preopen_checks_plate (key or INCLUDE). */
const PLATE_INDEX_SET = /(^|, )(status|qc_signed_at|consumed_at|vehicle_number|submitted_at) = /;

async function updateRows(tx: Tx, inputs: Row, text: string): Promise<Row[]> {
  const m = /^UPDATE (fc_preopen_checks|fc_preopen_actions) SET (.+?) WHERE (.+?)(;.*)?$/.exec(text);
  if (!m) throw new Error('lockingDb: unparsed UPDATE');
  const table: TableName = m[1] === 'fc_preopen_checks' ? 'checks' : 'actions';
  if (table === 'checks') {
    await acquire(tx, `check:${String(inputs.id)}`);
    const row = all('checks', tx).find((r) => r.id === inputs.id);
    if (row && PLATE_INDEX_SET.test(m[2])) await acquire(tx, `plate:${String(row.vehicle_number)}`);
  }
  const hits = all(table, tx).filter((r) => matches(m[3], r, inputs));
  hits.forEach((r) => write(table, tx, String(r.id), applySet(m[2], r, inputs, table)));
  return /@@ROWCOUNT/.test(text) ? [{ n: hits.length }] : [];
}

async function supersede(tx: Tx, inputs: Row, text: string): Promise<Row[]> {
  const m = /^UPDATE c SET (.+?) OUTPUT .+? WHERE (.+)$/.exec(text);
  if (!m) throw new Error('lockingDb: unparsed supersede');
  const hits = (await lockPlate(tx, inputs.plate)).map((r) => visible(tables.checks.get(String(r.id))!, tx)!)
    .filter((r) => matches(m[2], r, inputs));
  hits.forEach((r) => write('checks', tx, String(r.id), applySet(m[1], r, inputs, 'checks')));
  return hits.map((r) => ({ id: r.id, from_status: r.status }));
}

async function insertCheck(tx: Tx, inputs: Row): Promise<Row[]> {
  await acquire(tx, `plate:${String(inputs.vehicle_number)}`);
  await acquire(tx, `check:${String(inputs.id)}`);
  const live = [...tables.checks.values()].map((v) => v.pending?.data ?? v.committed).filter((r): r is Row => r !== null);
  if (live.some((r) => r.voucher_id === inputs.voucher_id || r.ref === inputs.ref)) throw sqlError(2627, 'UNIQUE KEY violation');
  const at = now();
  write('checks', tx, String(inputs.id), {
    ...inputs, qc_signed_by_user_id: null, qc_signed_at: null, qc_note: null, qc_pdf_url: null, suggested_status: null,
    confirmed_status: null, consumed_by_kind: null, consumed_ref: null, consumed_at: null,
    lapsed_at: inputs.status === 'LAPSED' ? at : null, created_at: at, updated_at: at, row_version: nextVersion(),
  });
  return [];
}

async function insertAction(tx: Tx, inputs: Row): Promise<Row[]> {
  write('actions', tx, String(inputs.id), {
    field_ref: null, mark_ids: '[]', created_by_user_id: null, ...inputs, status: inputs.status ?? 'OPEN',
    assignee_note: null, done_note: null, waive_reason: null, done_by_user_id: null, done_at: null,
    verified_by_user_id: null, verified_at: null, workshop_job_id: null, created_at: now(), updated_at: null,
  });
  return [];
}

async function insertEvent(tx: Tx, inputs: Row): Promise<Row[]> {
  const id = String(++fake.eventSeq);
  write('events', tx, id, { ...inputs, id, at: now() });
  return [];
}

async function mergeCounter(tx: Tx): Promise<Row[]> {
  await acquire(tx, 'counter');
  const row = tables.counter.get('2026');
  const last = Number((row && visible(row, tx)?.last_no) ?? 0) + 1;
  write('counter', tx, '2026', { id: '2026', yr: 2026, last_no: last });
  return [{ yr: 2026, last_no: last }];
}

async function latestLocked(tx: Tx, inputs: Row): Promise<Row[]> {
  return [...(await lockPlate(tx, inputs.plate))].map((r) => visible(tables.checks.get(String(r.id))!, tx)!).sort(newestFirst).slice(0, 1);
}

async function newerLocked(tx: Tx, inputs: Row): Promise<Row[]> {
  const rows = (await lockPlate(tx, inputs.plate)).map((r) => visible(tables.checks.get(String(r.id))!, tx)!);
  return rows.filter((r) => time(r.submitted_at) > time(inputs.submitted_at)).sort(newestFirst).slice(0, 1);
}

const plateEvents = (plate: unknown, types: string[], after: unknown, skip?: (e: RentalEvent) => boolean): boolean =>
  fake.rentalEvents.some((e) => e.plate === plate && types.includes(e.type) && e.at.getTime() > time(after) && !skip?.(e));

/** The guard's read (stateSql): the plate's latest check plus the defence-in-depth flags. */
async function guardState(tx: Tx, inputs: Row): Promise<Row[]> {
  const latest = all('checks', tx).filter((r) => r.vehicle_number === inputs.plate).sort(newestFirst)[0];
  if (!latest) return [];
  const job = inputs.jobId as string | undefined;
  const ownHandout = (e: RentalEvent): boolean => job !== undefined && e.bookingId === job && ['CHECK_OUT', 'EXCHANGE_OUT'].includes(e.type);
  const used = latest.status === 'QC_PASSED' && latest.qc_signed_at != null
    && (plateEvents(latest.vehicle_number, ['CHECK_OUT', 'EXCHANGE_OUT', 'CHECK_IN', 'EXCHANGE_IN', 'PICKUP'], latest.qc_signed_at, ownHandout)
      || plateEvents(latest.vehicle_number, ['CHECK_OUT', 'EXCHANGE_OUT'], latest.submitted_at, ownHandout));
  const returned = latest.status === 'CONSUMED' && latest.consumed_at != null
    && plateEvents(latest.vehicle_number, ['CHECK_IN', 'EXCHANGE_IN', 'PICKUP'], latest.consumed_at);
  return [{ ...latest, used_since_pass: used ? 1 : 0, ...(job ? { returned_since_consume: returned ? 1 : 0 } : {}) }];
}

const HANDLERS: Array<[RegExp, Handler]> = [
  [/^MERGE fc_preopen_check_counters/, mergeCounter],
  [/^SELECT id FROM fc_preopen_checks WHERE voucher_id = @voucher_id$/, async (tx, i) =>
    all('checks', tx).filter((r) => r.voucher_id === i.voucher_id).map((r) => ({ id: r.id }))],
  [/^SELECT TOP 1 c\.id, c\.ref FROM fc_preopen_checks c WITH \(UPDLOCK, HOLDLOCK\)/, newerLocked],
  [/^SELECT TOP 1 id, ref, status, consumed_at, lapsed_at, consumed_ref FROM fc_preopen_checks WITH \(UPDLOCK, HOLDLOCK\)/, latestLocked],
  [/^SELECT id FROM fc_preopen_checks WITH \(UPDLOCK, HOLDLOCK\) WHERE id = @id$/, async (tx, i) => {
    await acquire(tx, `check:${String(i.id)}`);
    return all('checks', tx).filter((r) => r.id === i.id).map((r) => ({ id: r.id }));
  }],
  [/FROM fc_preopen_checks c( WITH \(UPDLOCK, HOLDLOCK\))? LEFT JOIN users qu/, async (tx, i, text) => {
    const plate = all('checks', tx).find((r) => r.id === i.id)?.vehicle_number;
    if (/@lock_plate/.test(text) && plate != null) await acquire(tx, `plate:${String(plate)}`);
    if (/WITH \(UPDLOCK, HOLDLOCK\)/.test(text)) await acquire(tx, `check:${String(i.id)}`);
    return all('checks', tx).filter((r) => r.id === i.id).map((r) => ({ ...r, qc_signed_by_name: null }));
  }],
  [/AS used_since_pass/, guardState],
  [/^INSERT INTO fc_preopen_checks /, (tx, i) => insertCheck(tx, i)],
  [/^INSERT INTO fc_preopen_actions /, (tx, i) => insertAction(tx, i)],
  [/^INSERT INTO fc_preopen_events /, (tx, i) => insertEvent(tx, i)],
  [/^UPDATE c SET status = 'LAPSED'/, supersede],
  [/^UPDATE fc_preopen_(checks|actions) SET /, updateRows],
  [/FROM fc_preopen_actions a /, async (tx, i) => all('actions', tx).filter((r) => r.check_id === i.check_id)
    .sort((a, b) => Number(a.sort) - Number(b.sort)).map((r) => ({ ...r, done_by_name: null, verified_by_name: null }))],
  [/FROM fc_preopen_events e /, async (tx, i) => all('events', tx).filter((r) => r.check_id === i.check_id)
    .sort((a, b) => Number(a.id) - Number(b.id)).map((r) => ({ ...r, actor_name: null }))],
  [/^SELECT form_data FROM fc_vehicle_voucher_forms/, async () => []],
  [/FROM workshop_jobs w /, async () => []],
];

// ---------------------------------------------------------------- mssql surface

class Request {
  private readonly inputs: Row = {};
  constructor(private readonly tx: Tx | null) {}
  input(name: string, typeOrValue: unknown, value?: unknown): this {
    this.inputs[name] = arguments.length >= 3 ? value : typeOrValue;
    return this;
  }
  async query(raw: string): Promise<{ recordset: Row[] }> {
    const text = normalize(raw);
    await new Promise((r) => setImmediate(r));
    for (const hook of [...fake.hooks]) if (hook.re.test(text)) await hook.run(this.inputs);
    const hit = HANDLERS.find(([re]) => re.test(text));
    if (!hit) {
      fake.unhandled.push(text);
      throw new Error(`lockingDb: unhandled SQL ${text.slice(0, 80)}`);
    }
    const tx = this.tx ?? beginTx();
    try {
      const recordset = await hit[1](tx, { ...this.inputs }, text);
      if (!this.tx) end(tx, true);
      return { recordset };
    } catch (error) {
      if (!this.tx) end(tx, false);
      throw error;
    }
  }
}

function beginTx(): Tx {
  const tx = new Tx();
  fake.open.add(tx);
  return tx;
}

class Transaction {
  tx: Tx | null = null;
  async begin(): Promise<void> { this.tx = beginTx(); }
  async commit(): Promise<void> { fake.commits++; end(this.tx!, true); }
  async rollback(): Promise<void> { fake.rollbacks++; end(this.tx!, false); }
}

const type = (name: string) => Object.assign(() => name, { toString: () => name });

const sql = {
  Transaction,
  Request: class extends Request {
    constructor(t: Transaction) { super(t.tx); }
  },
  VarChar: type('VarChar'), NVarChar: type('NVarChar'), Int: type('Int'), SmallInt: type('SmallInt'),
  Bit: type('Bit'), DateTime2: type('DateTime2'), MAX: -1,
};

const pool = { request: () => new Request(null) };

export const dbModule = { sql, getPool: async () => pool, getReadPool: async () => pool };
