import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  sql: { VarChar: () => 'VarChar', NVarChar: () => 'NVarChar' },
}));
vi.mock('@/server/fieldPermissions', () => ({ canViewModule: vi.fn(async () => true) }));
vi.mock('@/server/detailing/displayNames', async (orig) => ({
  ...(await orig<typeof import('@/server/detailing/displayNames')>()),
  getDisplayNamesByEmail: vi.fn(async () => new Map([['bob@x.com', 'Bob Tan'], ['ann@x.com', 'Ann Lee']])),
}));

import { GET } from './route';

interface HistoryEvent {
  at: string;
  kind: string;
  label: string;
  detail: string | null;
  actor: string | null;
  actorName?: string | null;
}

/** The four queries the route fires, in Promise.all order. */
function makePool(sets: { actions?: unknown[]; audit?: unknown[]; moves?: unknown[]; job?: unknown[] }) {
  const queue = [sets.actions ?? [], sets.audit ?? [], sets.moves ?? [], sets.job ?? []];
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

const req = (id = 'JOB1') => new NextRequest(`http://localhost/api/detailing/history?id=${id}`);

async function events(res: Response): Promise<HistoryEvent[]> {
  const json = await res.json();
  expect(json.success).toBe(true);
  return json.data as HistoryEvent[];
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'u@x.com', role: 'manager' });
});

describe('GET /api/detailing/history — chronological order', () => {
  it('returns newest first, oldest last', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      actions: [
        { action: 'MARKED_FAILED', reason: 'no access', detail: null, actor_name: 'Ann', created_at: '2026-07-20T10:00:00Z' },
      ],
      audit: [
        { field_name: 'status', new_value: 'COMPLETED', summary: null, user_name: 'Bob', created_at: '2026-07-21T08:00:00Z' },
      ],
      moves: [
        { reason: 'CARRY_FORWARD', from_date: '2026-07-18', from_slot: '0930', to_date: '2026-07-19', to_slot: '0930', moved_by: 'system', created_at: '2026-07-19T00:05:00Z' },
      ],
      job: [{ created_at: '2026-07-18T02:00:00Z', job_date: '2026-07-18', time_slot: '0930' }],
    }));

    const list = await events(await GET(req()));
    const times = list.map((e) => new Date(e.at).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(list[0]?.kind).toBe('STATUS');
  });

  it('tails the list with "Job created by <name>" from the JOB_CREATED row', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      actions: [
        { action: 'JOB_CREATED', reason: 'Job created', detail: '0930 · 2026-07-18', actor_name: 'Cara Lim', created_at: '2026-07-18T02:00:00Z' },
        { action: 'SCOPE_REMOVED', reason: 'wrong scope', detail: null, actor_name: 'Ann', created_at: '2026-07-19T02:00:00Z' },
      ],
      job: [{ created_at: '2026-07-18T02:00:00Z', job_date: '2026-07-18', time_slot: '0930' }],
    }));

    const list = await events(await GET(req()));
    expect(list.at(-1)?.label).toBe('Job created by Cara Lim');
    // The creation reason is a channel stamp, never surfaced as "Reason: …".
    expect(list.at(-1)?.detail).toBe('0930 · 2026-07-18');
    expect(list.filter((e) => e.kind === 'JOB_CREATED')).toHaveLength(1);
  });

  it('falls back to a nameless "Job created" entry for jobs with no stamp', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      audit: [
        { field_name: 'remarks', new_value: 'x', summary: 'Updated remarks', user_name: 'Bob', created_at: '2026-07-19T08:00:00Z' },
      ],
      job: [{ created_at: '2026-07-18T02:00:00Z', job_date: '2026-07-18', time_slot: '0930' }],
    }));

    const list = await events(await GET(req()));
    expect(list.at(-1)).toMatchObject({ kind: 'JOB_CREATED', label: 'Job created', actor: null });
    expect(list).toHaveLength(2);
  });

  it('omits the creation entry when the job row is gone', async () => {
    m.getReadPool.mockResolvedValue(makePool({ job: [] }));
    expect(await events(await GET(req()))).toEqual([]);
  });

  it('pins the creation entry behind same-second activity', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      actions: [
        { action: 'JOB_CREATED', reason: 'Job created', detail: null, actor_name: 'Cara', created_at: '2026-07-18T02:00:00Z' },
      ],
      audit: [
        { field_name: 'status', new_value: 'PENDING', summary: null, user_name: 'Cara', created_at: '2026-07-18T02:00:00Z' },
      ],
      job: [{ created_at: '2026-07-18T02:00:00Z' }],
    }));

    const list = await events(await GET(req()));
    expect(list.at(-1)?.kind).toBe('JOB_CREATED');
  });

  it('adds the actor\'s current display name, keeping the stored actor', async () => {
    m.getReadPool.mockResolvedValue(makePool({
      actions: [
        { action: 'MARKED_FAILED', reason: 'no access', detail: null, actor_name: null, actor_email: 'ann@x.com', created_at: '2026-07-20T10:00:00Z' },
      ],
      audit: [
        { field_name: 'status', new_value: 'COMPLETED', summary: null, user_name: 'bob@x.com', user_email: null, created_at: '2026-07-21T08:00:00Z' },
        { field_name: 'remarks', new_value: 'x', summary: 'Updated remarks', user_name: 'Zed', user_email: 'zed@x.com', created_at: '2026-07-21T07:00:00Z' },
      ],
      moves: [
        { reason: 'MANUAL', from_date: '2026-07-18', from_slot: '0930', to_date: '2026-07-19', to_slot: '0930', moved_by: 'BOB@x.com', created_at: '2026-07-19T00:05:00Z' },
      ],
      job: [{ created_at: '2026-07-18T02:00:00Z' }],
    }));

    const list = await events(await GET(req()));
    expect(list.find((e) => e.kind === 'STATUS')).toMatchObject({ actor: 'bob@x.com', actorName: 'Bob Tan' });
    expect(list.find((e) => e.kind === 'UPDATE')).toMatchObject({ actor: 'Zed', actorName: 'Zed' });
    expect(list.find((e) => e.kind === 'MOVE')?.actorName).toBe('Bob Tan');
    expect(list.find((e) => e.kind === 'MARKED_FAILED')?.actorName).toBe('Ann Lee');
  });

  it('rejects a missing id', async () => {
    const res = await GET(new NextRequest('http://localhost/api/detailing/history'));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/detailing/history — timestamps', () => {
  it('sends ISO instants when the driver returns Date objects', async () => {
    const created = new Date('2026-10-12T12:00:00Z');
    m.getReadPool.mockResolvedValue(makePool({
      actions: [{ action: 'MARKED_FAILED', reason: 'no access', detail: null, actor_name: 'Ann', created_at: created }],
      audit: [{ field_name: 'status', new_value: 'COMPLETED', summary: null, user_name: 'Bob', created_at: created }],
      moves: [{ reason: 'CARRY_FORWARD', from_date: '2026-10-12', from_slot: '0930', to_date: '2026-10-12', to_slot: 'WAITLIST', moved_by: 'system', created_at: created }],
      job: [{ created_at: created, job_date: '2026-10-12', time_slot: '0930' }],
    }));

    const list = await events(await GET(req()));
    expect(list.length).toBeGreaterThan(0);
    for (const e of list) expect(e.at).toBe('2026-10-12T12:00:00.000Z');
  });
});
