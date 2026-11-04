import { beforeEach, describe, expect, it, vi } from 'vitest';

/* Mocked mssql driver: each query() call consumes the next queued result or error. */
const m = vi.hoisted(() => {
  const queue: (unknown | Error)[] = [];
  const sqlTexts: string[] = [];
  const inputs: Record<string, unknown>[] = [];
  const query = vi.fn(async (text: string) => {
    sqlTexts.push(text);
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next ?? { recordset: [], recordsets: [] };
  });
  const request = vi.fn(() => {
    const bound: Record<string, unknown> = {};
    inputs.push(bound);
    const ctx = {
      input: vi.fn((name: string, _type: unknown, value: unknown) => {
        bound[name] = value;
        return ctx;
      }),
      query,
    };
    return ctx;
  });
  const pool = { request };
  return { queue, sqlTexts, inputs, query, getPool: vi.fn(async () => pool), getReadPool: vi.fn(async () => pool) };
});

vi.mock('@/lib/db', () => {
  const t = (name: string) => Object.assign(() => name, { toString: () => name });
  return {
    getPool: m.getPool,
    getReadPool: m.getReadPool,
    sql: { UniqueIdentifier: 'UniqueIdentifier', NVarChar: t('NVarChar'), VarBinary: t('VarBinary'), Bit: 'Bit', Int: 'Int' },
  };
});

import {
  deleteProviderIfUnassigned,
  outcomeOf,
  recordTest,
  RepoOutcomeError,
  setAssignment,
  updateProvider,
  type ProviderRecord,
} from './providerRepo';

const ID = '4a3b2c1d-0e9f-4a8b-9c7d-6e5f4a3b2c1d';
const RV = Buffer.alloc(8, 7);
const outcome = (value: string) => ({ recordset: [{ outcome: value }], recordsets: [[{ outcome: value }]] });
function sqlError(number: number, message = `SQL error ${number}`) {
  return Object.assign(new Error(message), { number });
}
const record: ProviderRecord = {
  name: 'Synthetic', type: 'openai', endpoint: 'https://api.openai.com/v1', modelId: 'm', displayAlias: null,
  keyCiphertext: 'v1:00000000:a:b:c', keyHint: '…abcd', keyKid: '00000000',
  capabilities: { supportsTools: false, supportsStreaming: true, tokenParam: 'max_tokens', toolReasoningEffort: null },
  test: { ok: true, message: 'ok', latencyMs: 1 },
};
const caps = record.capabilities;

beforeEach(() => {
  m.queue.length = 0;
  m.sqlTexts.length = 0;
  m.inputs.length = 0;
  m.query.mockClear();
});

describe('outcomeOf', () => {
  it('throws instead of guessing when the outcome row is missing or unknown', () => {
    expect(() => outcomeOf({ recordset: [], recordsets: [] } as never, ['ok'] as const)).toThrow(RepoOutcomeError);
    expect(() => outcomeOf(outcome('weird') as never, ['ok'] as const)).toThrow(RepoOutcomeError);
    expect(outcomeOf(outcome('ok') as never, ['ok'] as const)).toBe('ok');
  });
});

describe('updateProvider', () => {
  it('guards on row_ver and on the ops tool requirement inside the UPDATE', async () => {
    m.queue.push(outcome('ok'));
    await updateProvider(ID, RV, record, 'admin@example.com');
    const text = m.sqlTexts[0];
    expect(text).toMatch(/WHERE id = @id AND row_ver = @rv/);
    expect(text).toMatch(/AND NOT \(@tools = 0 AND EXISTS \(\s*SELECT 1 FROM fc_ai_provider_assignments WITH \(UPDLOCK, HOLDLOCK\)\s*WHERE usage = N'ops_assistant' AND provider_id = @id\)\)/);
    expect(m.inputs[0].rv).toBe(RV);
  });

  it.each(['ok', 'conflict', 'missing', 'ops-needs-tools'])('passes through the %s outcome', async (value) => {
    m.queue.push(outcome(value));
    expect(await updateProvider(ID, RV, record, 'a')).toBe(value);
  });

  it('throws when the batch returns no outcome', async () => {
    m.queue.push({ recordset: [], recordsets: [] });
    await expect(updateProvider(ID, RV, record, 'a')).rejects.toBeInstanceOf(RepoOutcomeError);
  });
});

describe('recordTest', () => {
  it('guards on row_ver and keeps tools for an ops-assigned provider under lock', async () => {
    m.queue.push(outcome('conflict'));
    expect(await recordTest(ID, RV, record.test, caps, false, 'a')).toBe('conflict');
    expect(m.sqlTexts[0]).toMatch(/WHERE id = @id AND row_ver = @rv/);
    expect(m.sqlTexts[0]).toMatch(/@tools = 1 OR NOT EXISTS/);
    expect(m.inputs[0].rv).toBe(RV);
  });
});

describe('deadlock retry on edit and retest writes', () => {
  it('updateProvider retries once on 1205', async () => {
    m.queue.push(sqlError(1205), outcome('ok'));
    expect(await updateProvider(ID, RV, record, 'a')).toBe('ok');
    expect(m.query).toHaveBeenCalledTimes(2);
  });

  it('recordTest retries once on 1205 and gives up on the second', async () => {
    m.queue.push(sqlError(1205), outcome('ok'));
    expect(await recordTest(ID, RV, record.test, caps, false, 'a')).toBe('ok');
    m.queue.push(sqlError(1205), sqlError(1205));
    await expect(recordTest(ID, RV, record.test, caps, false, 'a')).rejects.toMatchObject({ number: 1205 });
    expect(m.query).toHaveBeenCalledTimes(4);
  });
});

describe('deleteProviderIfUnassigned', () => {
  it('retries once on a deadlock', async () => {
    m.queue.push(sqlError(1205, 'Transaction was deadlocked'), outcome('deleted'));
    expect(await deleteProviderIfUnassigned(ID)).toBe('deleted');
    expect(m.query).toHaveBeenCalledTimes(2);
  });

  it('gives up after a second deadlock', async () => {
    m.queue.push(sqlError(1205), sqlError(1205));
    await expect(deleteProviderIfUnassigned(ID)).rejects.toMatchObject({ number: 1205 });
    expect(m.query).toHaveBeenCalledTimes(2);
  });

  it('maps the FK violation to assigned and never retries other errors', async () => {
    m.queue.push(sqlError(547));
    expect(await deleteProviderIfUnassigned(ID)).toBe('assigned');
    expect(m.query).toHaveBeenCalledTimes(1);
  });

  it('throws on a missing outcome', async () => {
    m.queue.push({ recordset: [], recordsets: [] });
    await expect(deleteProviderIfUnassigned(ID)).rejects.toBeInstanceOf(RepoOutcomeError);
  });
});

describe('setAssignment', () => {
  it('retries once on a deadlock when assigning', async () => {
    m.queue.push(sqlError(1205), outcome('ok'));
    expect(await setAssignment('ops_assistant', ID, 'a', true)).toBe('ok');
    expect(m.query).toHaveBeenCalledTimes(2);
  });

  it('retries once on a deadlock when clearing and requires the ok outcome', async () => {
    m.queue.push(sqlError(1205), outcome('ok'));
    expect(await setAssignment('insights_chat', null, 'a', false)).toBe('ok');
    m.queue.push({ recordset: [], recordsets: [] });
    await expect(setAssignment('insights_chat', null, 'a', false)).rejects.toBeInstanceOf(RepoOutcomeError);
  });

  it('maps a missing fc_ai_* table to AiTablesMissingError', async () => {
    m.queue.push(sqlError(208, "Invalid object name 'fc_ai_provider_assignments'."));
    await expect(setAssignment('ops_assistant', ID, 'a', true)).rejects.toMatchObject({ name: 'AiTablesMissingError' });
  });
});
