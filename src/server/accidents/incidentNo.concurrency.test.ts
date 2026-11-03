/**
 * Concurrency model of the incident-number protocol: the counter row is a
 * lock held from the MERGE until commit/rollback (what UPDLOCK + HOLDLOCK
 * give on SQL Server), the bump is only visible once committed, and a
 * rolled-back create discards it. Many concurrent createCase calls — some
 * failing after allocation — must still yield unique, gapless numbers.
 */
import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => {
  const state = { committed: 0, lock: Promise.resolve() as Promise<void> };
  class Tx {
    pending: number | null = null;
    release: (() => void) | null = null;
    async begin() {}
    async commit() {
      if (this.pending !== null) state.committed = this.pending;
      this.release?.();
    }
    async rollback() {
      this.release?.();
    }
  }
  class Request {
    inputs: Record<string, unknown> = {};
    constructor(private readonly tx: Tx) {}
    input(name: string, _type: unknown, value?: unknown) {
      this.inputs[name] = value;
      return this;
    }
    async query(text: string) {
      if (/MERGE fc_accident_incident_counters/.test(text)) {
        const prev = state.lock;
        let release!: () => void;
        state.lock = new Promise<void>((r) => { release = r; });
        await prev; // queue on the row lock
        this.tx.release = release;
        this.tx.pending = state.committed + 1;
        await new Promise((r) => setTimeout(r, Math.random() * 3));
        return { recordset: [{ yr: 2026, last_no: this.tx.pending }] };
      }
      if (/INSERT INTO fc_accident_cases/.test(text) && String(this.inputs.descr).startsWith('fail')) {
        throw Object.assign(new Error('insert failed'), { number: 2627 });
      }
      if (/OBJECT_ID\('fc_accident_incident_counters'\)/.test(text)) return { recordset: [{ ready: 1 }] };
      return { recordset: [] };
    }
  }
  const type = () => 'T';
  const sql = { Transaction: Tx, Request, VarChar: type, NVarChar: type, Int: type, DateTime2: type };
  const pool = { request: () => new Request(new Tx()) };
  return { state, dbModule: { sql, getPool: async () => pool, getReadPool: async () => pool } };
});

vi.mock('@/lib/db', () => m.dbModule);
import { createCase } from './cases';

describe('incident number allocation under concurrency', () => {
  it('is unique and gapless even when some creates roll back', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) =>
        createCase({ vehicleNo: 'SBA1234A', description: i % 4 === 0 ? 'fail' : 'ok' }, { userId: 1 })),
    );
    const numbers = results
      .flatMap((r) => (r.status === 'fulfilled' ? [r.value.incidentNo] : []))
      .map((n) => Number(n.slice(-5)))
      .sort((a, b) => a - b);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(8);
    expect(numbers).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    expect(m.state.committed).toBe(22);
  });
});
