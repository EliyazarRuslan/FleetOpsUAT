import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int', TinyInt: 'TinyInt', DateTime2: 'DateTime2' },
}));

import { saveReading, listReadings, attachReadingPhoto } from './store';

function pool(answers: (q: string) => unknown[]) {
  const sent: { q: string; inputs: Record<string, unknown> }[] = [];
  return {
    sent,
    request: () => {
      const inputs: Record<string, unknown> = {};
      const c: Record<string, unknown> = {};
      c.input = (n: string, _t: unknown, v: unknown) => { inputs[n] = v; return c; };
      c.query = async (q: string) => { sent.push({ q, inputs }); return { recordset: answers(q), rowsAffected: [1] }; };
      return c;
    },
  } as unknown as Parameters<typeof saveReading>[0] & { sent: { q: string; inputs: Record<string, unknown> }[] };
}

const INPUT = { odometer: 81204, energy: 'FUEL' as const, fuelEighths: 4, batteryPct: null, photoTakenAt: '2026-09-30T01:00:00.000Z', clientReadingId: 'rd_1' };
const ARGS = { jobId: 'job-1', visitSeq: 1, role: 'USER' as const, checkpoint: 'START' as const, vehicleNo: 'GBN2441A', input: INPUT, mobileUserId: 'mu-1', capturedBy: 'Ravi' };

describe('saveReading', () => {
  it('replaces the checkpoint\'s previous reading and stores the new one', async () => {
    const p = pool(() => []);
    expect(await saveReading(p, ARGS)).toBe('SAVED');
    const del = p.sent.find((s) => /DELETE FROM fc_vehicle_readings/.test(s.q));
    expect(del?.inputs).toMatchObject({ job: 'job-1', role: 'USER', checkpoint: 'START', seq: 1 });
    const ins = p.sent.find((s) => /INSERT INTO fc_vehicle_readings/.test(s.q));
    expect(ins?.inputs).toMatchObject({ odometer: 81204, energy: 'FUEL', fuel: 4, battery: null, key: 'rd_1', user: 'mu-1', veh: 'GBN2441A' });
  });

  it('is idempotent on the device reading id', async () => {
    const p = pool((q) => (/SELECT TOP 1 id FROM fc_vehicle_readings/.test(q) ? [{ id: 9 }] : []));
    expect(await saveReading(p, ARGS)).toBe('DUPLICATE');
    expect(p.sent.some((s) => /INSERT INTO fc_vehicle_readings/.test(s.q))).toBe(false);
  });
});

describe('listReadings', () => {
  it('maps rows and joins the dashboard photo', async () => {
    const p = pool(() => [{
      role: 'REPLACEMENT', stage: 'HANDOVER', visit_seq: null, vehicle_no: 'GBJ5048D', odometer_km: 5012,
      energy: 'EV', fuel_eighths: null, battery_pct: 90, photo_taken_at: null, photo_url: '/uploads/x.jpg',
      captured_by: 'Ravi', captured_at: new Date('2026-09-30T02:00:00Z'),
    }]);
    const rows = await listReadings(p, 'job-1');
    expect(rows[0]).toMatchObject({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', odometer: 5012, energy: 'EV', batteryPct: 90, photoUrl: '/uploads/x.jpg', capturedAt: '2026-09-30T02:00:00.000Z' });
    expect(p.sent[0].q).toMatch(/fc_vehicle_reading_photos/);
  });
});

describe('attachReadingPhoto', () => {
  it('stores the photo against the reading id once per url', async () => {
    const p = pool(() => []);
    await attachReadingPhoto(p, { clientReadingId: 'rd_1', mobileUserId: 'mu-1', url: '/uploads/x.jpg' });
    expect(p.sent[0].q).toMatch(/IF NOT EXISTS/);
    expect(p.sent[0].inputs).toMatchObject({ key: 'rd_1', user: 'mu-1', url: '/uploads/x.jpg' });
  });
});
