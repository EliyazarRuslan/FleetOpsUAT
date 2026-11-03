import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
import { callsMatching, onSql, resetDb } from './__fixtures__/fakeDb';
import { listEvents, recordEvent } from './events';
import { dbModule } from './__fixtures__/fakeDb';

beforeEach(() => resetDb());

describe('recordEvent', () => {
  it('binds every value and clips long text to the column sizes', async () => {
    const pool = await dbModule.getPool();
    await recordEvent(() => pool.request() as never, 'a1', { kind: 'STATUS', from: 'x'.repeat(300), to: 'QC', note: 'n'.repeat(1200) }, { mobileUserId: 'mu-1' });
    const call = callsMatching(/INSERT INTO fc_accident_events/)[0];
    expect(call.inputs).toMatchObject({ case_id: 'a1', kind: 'STATUS', to_value: 'QC', actor_user_id: null, actor_mobile_user_id: 'mu-1' });
    expect((call.inputs.from_value as string).length).toBe(200);
    expect((call.inputs.note as string).length).toBe(1000);
  });
});

describe('listEvents', () => {
  it('returns the case timeline oldest first with the actor name', async () => {
    onSql(/FROM fc_accident_events e/, [{
      id: '5', kind: 'NRIC_REVEAL', from_value: null, to_value: 'driver', note: 'insurer query',
      actor_user_id: 2, actor_mobile_user_id: null, actor_name: 'Siti', at: new Date(0),
    }]);
    expect(await listEvents('a1')).toEqual([{
      id: 5, kind: 'NRIC_REVEAL', from: null, to: 'driver', note: 'insurer query',
      actorUserId: 2, actorMobileUserId: null, actorName: 'Siti', at: new Date(0),
    }]);
    expect(callsMatching(/FROM fc_accident_events e/)[0].sql).toMatch(/ORDER BY e\.at, e\.id/);
  });
});
