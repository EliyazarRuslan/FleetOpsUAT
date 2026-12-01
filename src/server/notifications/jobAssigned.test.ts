import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn(), sql: {} }));
const { describeAssignment } = await import('./jobAssigned');

describe('describeAssignment', () => {
  it('detailing job: plate in the title, model · visit · date in the body, opens the job form', () => {
    const n = describeAssignment('DETAILING', 'job-7', {
      plate: 'smq2659t',
      model: 'TOYOTA CAMRY 4-DOOR SEDAN (AUTO) 2.0',
      date: new Date('2026-12-02T01:00:00Z'),
      time: '09:00',
      visit: 'Servicing @ Toa Payoh',
    }, 2);
    expect(n.title).toBe('New job · SMQ2659T');
    expect(n.body).toBe('Toyota Camry 4-Door Sedan (Auto) 2.0 · Servicing @ Toa Payoh · Wed 2 Dec, 09:00');
    expect(n.url).toBe('/m/assignments/detailing?id=job-7');
    expect(n.dedupeKey).toBe('DETAILING:job-7:2');
    expect(n.kind).toBe('JOB_ASSIGNED');
  });

  it('recovery: opens the recovery detail; no facts still gives a usable alert', () => {
    const n = describeAssignment('BREAKDOWN', 'bc-1', { plate: null, model: null, date: null, time: null, visit: null });
    expect(n.title).toBe('New recovery');
    expect(n.body).toBe('Tap to open it.');
    expect(n.url).toBe('/m/recoveries/detail?id=bc-1');
    expect(n.dedupeKey).toBe('BREAKDOWN:bc-1:');
  });
});
