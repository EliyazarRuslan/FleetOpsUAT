import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(),
  results: [] as unknown[][],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
}));
vi.mock('@/server/accidents/schema', () => ({ hasAccidentManagementSchema: m.hasSchema }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.results.shift() ?? [] }; },
      };
      return r;
    },
  }),
  sql: { NVarChar: () => 'NVarChar', DateTime2: 'DateTime2' },
}));

import { accidentSource } from './accident';
import { incidentTimelineEvent, type IncidentEventRow } from './accidentIncidents';

const range = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-11-01T00:00:00Z') };
const ref = { vehicleNumber: 'SBA1234A', vehicleId: null };
const LEGACY = {
  id: 'L1', mx_accident_no: 'MX9', order_id: null, date_of_accident: '1/10/2026', reporting_date: null, cce: 'Amy',
  claim_type: 'OD', description: 'Rear bump', excess_amount: null, workshop: 'WS', mx_status: null, customer: null,
  repair_remarks: null, days_in_workshop: null, date_in_workshop: null, date_return: null, created_at: new Date('2026-10-02T02:00:00Z'),
};
const ROW = (over: Partial<IncidentEventRow> = {}): IncidentEventRow => ({
  event_id: '11', case_id: 'c1', incident_no: 'ACC-2026-00001', severity: 'MAJOR', kind: 'STATUS',
  from_value: 'TOWED', to_value: 'IN_WORKSHOP', note: null, actor_name: 'Amy Tan', at: new Date('2026-10-05T01:00:00Z'), ...over,
});

beforeEach(() => {
  m.calls.length = 0;
  m.results = [];
  m.hasSchema.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('accidentSource — flag off', () => {
  it('runs only the legacy query, unchanged (no incident filter, no event read)', async () => {
    m.results = [[LEGACY]];
    const events = await accidentSource.fetch(ref, range);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].sql).not.toContain('incident_no');
    expect(events.map((e) => [e.title, e.link])).toEqual([['Accident logged', '/accidents']]);
    expect(m.hasSchema).not.toHaveBeenCalled();
  });

  it('stats count only the legacy rows', async () => {
    m.results = [[{ total: 3, earliest: new Date('2026-01-01T00:00:00Z') }]];
    expect(await accidentSource.stats(ref)).toEqual({ count: 3, earliest: '2026-01-01T00:00:00.000Z' });
    expect(m.calls).toHaveLength(1);
  });
});

describe('accidentSource — flag on', () => {
  beforeEach(() => vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true'));

  it('legacy query skips incident cases; incident events come from the event trail', async () => {
    m.results = [[LEGACY], [ROW(), ROW({ event_id: 'accident', kind: 'ACCIDENT', from_value: null, to_value: null, actor_name: null })]];
    const events = await accidentSource.fetch(ref, range);
    expect(m.calls[0].sql).toContain('vehicle_number = @plate AND incident_no IS NULL');
    expect(m.calls[1].sql).toContain('FROM fc_accident_events e');
    expect(m.calls[1].inputs).toEqual({ plate: 'SBA1234A', from: range.from, to: range.to });
    expect(events.map((e) => e.title)).toEqual(['Accident logged', 'Accident case: In workshop', 'Accident ACC-2026-00001']);
  });

  it('schema missing behaves like flag off', async () => {
    m.hasSchema.mockResolvedValue(false);
    m.results = [[LEGACY]];
    await accidentSource.fetch(ref, range);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].sql).not.toContain('incident_no');
  });

  it('stats add the incident events and keep the earliest of both', async () => {
    m.results = [[{ total: 2, earliest: new Date('2026-05-01T00:00:00Z') }], [{ total: 4, earliest: new Date('2026-03-01T00:00:00Z') }]];
    expect(await accidentSource.stats(ref)).toEqual({ count: 6, earliest: '2026-03-01T00:00:00.000Z' });
  });
});

describe('incidentTimelineEvent', () => {
  it.each([
    [{ from_value: null, to_value: 'REPORTED', note: 'Case opened ACC-2026-00001' }, 'Accident reported', 'Case opened ACC-2026-00001'],
    [{ from_value: 'QC', to_value: 'CLOSED' }, 'Accident repaired & cleared', 'from Quality check'],
    [{ kind: 'BOOKING_OVERRIDE' as const, from_value: 'TOWED', to_value: 'Rental check-out · event 4 · SBA1234A', note: 'Customer ok (by m@x)' },
      'Accident hold overridden', 'Rental check-out · event 4 · SBA1234A · Customer ok (by m@x)'],
    [{ kind: 'ACCIDENT' as const, from_value: null, to_value: null }, 'Accident ACC-2026-00001', 'Major'],
  ])('%j', (over, title, detail) => {
    const e = incidentTimelineEvent(ROW(over));
    expect(e).toMatchObject({ title, detail, type: 'accident', link: '/accidents?tab=incidents&case=c1' });
  });

  it('links to the drawer, carries incident no. + severity, and ids are unique per event', () => {
    expect(incidentTimelineEvent(ROW())).toEqual({
      id: 'accident:c1:11', at: '2026-10-05T01:00:00.000Z', type: 'accident', title: 'Accident case: In workshop',
      actor: 'Amy Tan', detail: 'from Towed', link: '/accidents?tab=incidents&case=c1',
      meta: { 'Incident no.': 'ACC-2026-00001', Severity: 'Major' },
    });
  });

  it('drops an undated row', () => {
    expect(incidentTimelineEvent(ROW({ at: null }))).toBeNull();
  });
});
