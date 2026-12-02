import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ hasTable: vi.fn(), rows: [] as Record<string, unknown>[], queries: [] as string[], inputs: [] as unknown[], fail: false }));
vi.mock('./schema', () => ({ hasBackToBackTable: m.hasTable }));
vi.mock('@/lib/db', () => ({ sql: { NVarChar: (n: number) => `NVarChar(${n})` } }));

import { attachBackToBack, backToBackFactsFor, type BackToBackLinkRow } from './cardLinks';

const exec = {
  request: () => {
    const req = {
      input: (_n: string, _t: unknown, v: unknown) => { m.inputs.push(v); return req; },
      query: async (text: string) => {
        m.queries.push(text);
        if (m.fail) throw new Error('db down');
        return { recordset: m.rows };
      },
    };
    return req;
  },
} as never;

const row = (over: Partial<BackToBackLinkRow>): BackToBackLinkRow => ({ id: 1, sourceJobId: 'R', bJobId: 'B', status: 'OPEN', ...over });

beforeEach(() => {
  vi.clearAllMocks();
  m.hasTable.mockResolvedValue(true);
  m.rows = [];
  m.queries = [];
  m.inputs = [];
  m.fail = false;
});

describe('backToBackFactsFor', () => {
  it('source job: B job id, role source, open', () => {
    expect(backToBackFactsFor('R', [row({})])).toEqual({
      backToBackEnabled: true, backToBackRole: 'source', backToBackParentJobId: null, backToBackBJobId: 'B', hasOpenBackToBack: true,
    });
  });

  it('B job of an OPEN row: not "open" for its own scope (it may chain)', () => {
    expect(backToBackFactsFor('B', [row({})])).toMatchObject({ backToBackRole: 'b-job', hasOpenBackToBack: false });
  });

  it('B job: parent job id, role b-job; a CLOSED row still links (sign rules), but is not open', () => {
    expect(backToBackFactsFor('B', [row({ status: 'CLOSED' })])).toMatchObject({
      backToBackRole: 'b-job', backToBackParentJobId: 'R', backToBackBJobId: null, hasOpenBackToBack: false,
    });
  });

  it('UNDONE rows tie nothing; no row → nothing but enabled', () => {
    expect(backToBackFactsFor('R', [row({ status: 'UNDONE' })])).toEqual({
      backToBackEnabled: true, backToBackRole: null, backToBackParentJobId: null, backToBackBJobId: null, hasOpenBackToBack: false,
    });
  });

  it('chained job keeps both links; the newest row wins', () => {
    const rows = [row({ id: 1, sourceJobId: 'R', bJobId: 'B', status: 'CLOSED' }), row({ id: 2, sourceJobId: 'B', bJobId: 'C' }), row({ id: 3, sourceJobId: 'B', bJobId: 'C2', status: 'UNDONE' })];
    expect(backToBackFactsFor('B', rows)).toMatchObject({ backToBackParentJobId: 'R', backToBackBJobId: 'C', backToBackRole: 'source', hasOpenBackToBack: true });
  });
});

describe('attachBackToBack', () => {
  const cards = [{ type: 'DETAILING', id: 'R' }, { type: 'BREAKDOWN', id: 'X' }, { type: 'DETAILING', id: 'B' }];

  it('table missing → off on detailing cards, no ledger read', async () => {
    m.hasTable.mockResolvedValue(false);
    const out = await attachBackToBack(exec, cards);
    expect(out[0]).toMatchObject({ backToBackEnabled: false, backToBackRole: null });
    expect(out[1]).toEqual({ type: 'BREAKDOWN', id: 'X' });
    expect(m.queries).toHaveLength(0);
  });

  it('one batched read with bound ids; facts per card', async () => {
    m.rows = [{ id: 4, source_job_id: 'R', b_job_id: 'B', status: 'OPEN' }];
    const out = await attachBackToBack(exec, cards);
    expect(m.queries).toHaveLength(1);
    expect(m.queries[0]).toContain("status <> 'UNDONE'");
    expect(m.inputs).toEqual(['R', 'B']);
    expect(out[0]).toMatchObject({ backToBackEnabled: true, backToBackBJobId: 'B' });
    expect(out[2]).toMatchObject({ backToBackEnabled: true, backToBackParentJobId: 'R' });
  });

  it('a read failure leaves Back-To-Back off and logs', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.fail = true;
    const out = await attachBackToBack(exec, cards);
    expect(out[0]).toMatchObject({ backToBackEnabled: false });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('no detailing card → no reads', async () => {
    await attachBackToBack(exec, [{ type: 'BREAKDOWN', id: 'X' }]);
    expect(m.hasTable).not.toHaveBeenCalled();
  });
});
