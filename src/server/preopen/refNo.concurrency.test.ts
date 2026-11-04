/**
 * Concurrency model of the POC ref protocol (mirrors the accident incident
 * number test): the counter row is a lock held from the MERGE until
 * commit/rollback (what UPDLOCK + HOLDLOCK give on SQL Server), the bump is
 * only visible once committed, and a rolled-back create discards it. Many
 * concurrent transactions — some failing after allocation — must still yield
 * unique, gapless refs.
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
    constructor(private readonly tx: Tx) {}
    input() {
      return this;
    }
    async query(text: string) {
      if (/MERGE fc_preopen_check_counters/.test(text)) {
        const prev = state.lock;
        let release!: () => void;
        state.lock = new Promise<void>((r) => { release = r; });
        await prev; // queue on the row lock
        this.tx.release = release;
        this.tx.pending = state.committed + 1;
        await new Promise((r) => setTimeout(r, Math.random() * 3));
        return { recordset: [{ yr: 2026, last_no: this.tx.pending }] };
      }
      return { recordset: [] };
    }
  }
  const sql = { Transaction: Tx, Request };
  const pool = { request: () => new Request(new Tx()) };
  return { state, dbModule: { sql, getPool: async () => pool, getReadPool: async () => pool } };
});

vi.mock('@/lib/db', () => m.dbModule);
import { allocatePreopenRef } from './refNo';
import { inPreopenTransaction } from './txn';

describe('POC ref allocation under concurrency', () => {
  it('is unique and gapless even when some creates roll back', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) =>
        inPreopenTransaction(async (exec) => {
          const ref = await allocatePreopenRef(exec);
          if (i % 4 === 0) throw Object.assign(new Error('insert failed'), { number: 2627 });
          return ref;
        }, 'create')),
    );
    const refs = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const numbers = refs.map((ref) => Number(ref.slice(-5))).sort((a, b) => a - b);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(8);
    expect(refs.every((ref) => /^POC-2026-\d{5}$/.test(ref))).toBe(true);
    expect(numbers).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
    expect(m.state.committed).toBe(22);
  });
});
