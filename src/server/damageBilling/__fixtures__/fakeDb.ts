/**
 * Scripted stand-in for '@/lib/db' in the damage billing store tests:
 *   vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
 * Handlers match SQL by regex (first registered wins) and may be functions of
 * the bound inputs; every call is recorded with its inputs and whether it ran
 * on a transaction.
 */
type Row = Record<string, unknown>;
type Result = Row[] | Error | ((inputs: Record<string, unknown>) => Row[] | Error);

export interface Call {
  sql: string;
  inputs: Record<string, unknown>;
  tx: boolean;
}

export const db = {
  calls: [] as Call[],
  handlers: [] as Array<[RegExp, Result]>,
  begins: 0,
  commits: 0,
  rollbacks: 0,
};

export function resetDb(): void {
  db.calls.length = 0;
  db.handlers.length = 0;
  db.begins = 0;
  db.commits = 0;
  db.rollbacks = 0;
  // The schema probe answers "ready" unless a test overrides it first.
  onSql(/OBJECT_ID\('fc_damage_assessment_options'\) IS NOT NULL/, [{ ready: 1 }]);
}

/** Register a handler; later registrations for the same SQL win (prepended). */
export function onSql(re: RegExp, result: Result): void {
  db.handlers.unshift([re, result]);
}

export const callsMatching = (re: RegExp): Call[] => db.calls.filter((c) => re.test(c.sql));

class FakeRequest {
  inputs: Record<string, unknown> = {};
  constructor(private readonly tx = false) {}
  input(name: string, typeOrValue: unknown, value?: unknown) {
    this.inputs[name] = arguments.length >= 3 ? value : typeOrValue;
    return this;
  }
  async query(text: string) {
    db.calls.push({ sql: text, inputs: { ...this.inputs }, tx: this.tx });
    const hit = db.handlers.find(([re]) => re.test(text));
    const raw = hit ? hit[1] : [];
    const out = typeof raw === 'function' ? raw(this.inputs) : raw;
    if (out instanceof Error) throw out;
    return { recordset: out, recordsets: [out], rowsAffected: [out.length || 1] };
  }
  batch(text: string) {
    return this.query(text);
  }
}

class FakeTransaction {
  async begin() { db.begins++; }
  async commit() { db.commits++; }
  async rollback() { db.rollbacks++; }
}

const type = (name: string) => Object.assign(() => name, { toString: () => name });

const sql = {
  Request: class extends FakeRequest {
    constructor() { super(true); }
  },
  Transaction: FakeTransaction,
  VarChar: type('VarChar'),
  NVarChar: type('NVarChar'),
  Char: type('Char'),
  Int: type('Int'),
  SmallInt: type('SmallInt'),
  BigInt: type('BigInt'),
  Bit: type('Bit'),
  Decimal: type('Decimal'),
  DateTime2: type('DateTime2'),
  VarBinary: type('VarBinary'),
  MAX: -1,
};

const pool = { request: () => new FakeRequest(false) };

export const dbModule = {
  sql,
  getPool: async () => pool,
  getReadPool: async () => pool,
};

/** SQL Server error shape (number on the error, like mssql RequestError). */
export function sqlError(number: number, message = `SQL error ${number}`): Error {
  return Object.assign(new Error(message), { number });
}
