import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getReadPool: vi.fn() }));

vi.mock('@/server/accessControl', () => ({ requireModuleView: vi.fn(async () => ({})) }));
vi.mock('@/lib/accessCatalog', () => ({ getAccessModule: () => ({ fields: [{ key: 'remarks', label: 'Remarks' }] }) }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' },
}));
vi.mock('@/server/detailing/displayNames', async (orig) => ({
  ...(await orig<typeof import('@/server/detailing/displayNames')>()),
  getDisplayNamesByEmail: vi.fn(async () => new Map([['bob@x.com', 'Bob Tan'], ['cara@x.com', 'Cara Lim']])),
}));

import { GET } from './route';

interface JourneyEvent { at: string | null; kind: string; label: string; detail?: string; actorName?: string | null }

/** The four queries the route fires, in Promise.all order: job, moves, actions, edits. */
function makePool(sets: { job?: unknown[]; moves?: unknown[]; actions?: unknown[]; edits?: unknown[] }) {
  const queue = [sets.job ?? [], sets.moves ?? [], sets.actions ?? [], sets.edits ?? []];
  let i = 0;
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: queue[i++] ?? [] })),
      };
      return c;
    }),
  };
}

const req = () => new NextRequest('http://localhost/api/detailing/journey?id=JOB1');
const JOB = { job_date: '2026-07-18', time_slot: '0930', status: 'PENDING', created_at: '2026-07-18T02:00:00Z' };

async function events(res: Response): Promise<JourneyEvent[]> {
  const json = await res.json();
  expect(json.success).toBe(true);
  return json.data.events as JourneyEvent[];
}

beforeEach(() => vi.clearAllMocks());

describe('GET /api/detailing/journey — actor names', () => {
  it('shows current display names instead of stored emails', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      job: [JOB],
      actions: [{ action: 'JOB_CREATED', actor_name: null, actor_email: 'cara@x.com', created_at: '2026-07-18T02:00:00Z' }],
      edits: [{ user_name: 'bob@x.com', user_email: null, field_name: 'remarks', created_at: '2026-07-19T02:00:00Z' }],
      moves: [{ from_date: '2026-07-18', from_slot: '0930', to_date: '2026-07-19', to_slot: '1130', reason: 'MANUAL', moved_by: 'bob@x.com', created_at: '2026-07-18T05:00:00Z' }],
    }));
    const list = await events(await GET(req()));
    expect(list.find((e) => e.kind === 'CREATED')).toMatchObject({ label: 'Job created by Cara Lim', actorName: 'Cara Lim' });
    expect(list.find((e) => e.kind === 'EDITED')).toMatchObject({ label: 'Edited by Bob Tan', actorName: 'Bob Tan', detail: 'Remarks' });
    expect(list.find((e) => e.kind === 'MANUAL')).toMatchObject({ detail: 'by Bob Tan', actorName: 'Bob Tan' });
  });

  it('keeps a stored name that has no directory match', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      job: [JOB],
      edits: [{ user_name: 'Zed', user_email: 'zed@x.com', field_name: 'remarks', created_at: '2026-07-19T02:00:00Z' }],
    }));
    const list = await events(await GET(req()));
    expect(list.find((e) => e.kind === 'EDITED')?.label).toBe('Edited by Zed');
  });
});
