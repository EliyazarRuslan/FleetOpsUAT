import { vi } from 'vitest';

/**
 * Recording mssql pool double for read-path tests: every `request()` keeps its
 * bound inputs (name, type, value) and the SQL text it ran, and the responder
 * decides each query's rows (or throws to simulate a failure).
 *
 * Pair with a `sql` mock built by {@link sqlTypesMock} so bound types are
 * inspectable (`{ type: 'VarChar', length: 200 }`).
 */
export interface RecordedInput {
  name: string;
  type: unknown;
  value: unknown;
}

export interface RecordedQuery {
  text: string;
  inputs: RecordedInput[];
}

export type Responder = (q: RecordedQuery) => unknown[] | Promise<unknown[]>;

export function makeRecordingPool(responder: Responder) {
  const queries: RecordedQuery[] = [];
  const pool = {
    request: vi.fn(() => {
      const inputs: RecordedInput[] = [];
      const req = {
        input: vi.fn((name: string, type: unknown, value: unknown) => {
          inputs.push({ name, type, value });
          return req;
        }),
        query: vi.fn(async (text: string) => {
          const q = { text, inputs };
          queries.push(q);
          return { recordset: await responder(q) };
        }),
      };
      return req;
    }),
  };
  return { pool, queries };
}

/** `sql` stand-in whose sized types are inspectable values. */
export function sqlTypesMock() {
  return {
    VarChar: (length?: number) => ({ type: 'VarChar', length }),
    NVarChar: (length?: number) => ({ type: 'NVarChar', length }),
    Int: 'Int',
    Bit: 'Bit',
    MAX: 'MAX',
  };
}

/** Input value by name, for assertions. */
export function inputOf(q: RecordedQuery, name: string): RecordedInput | undefined {
  return q.inputs.find((i) => i.name === name);
}
