import { describe, expect, it } from 'vitest';
import type { ApiMark, ConditionsSection, LocalDraft, PrefillSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import type { PrefillReading } from '@/app/m/(app)/voucher-forms/_components/condition/readingsModel';
import { uuid } from '@/app/m/(app)/voucher-forms/_components/condition/conditionTestUtils';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { buildPrefill } from '@/server/vehicleCondition/prefill';
import { noNewDamagePayload } from './noNewDamage';

const NOW = new Date('2026-11-20T02:30:00.000Z');
const CONDITION_ID = uuid(1);

const COLLECTED: PrefillReading = { checkpoint: 'COLLECTED', odometer: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null, capturedAt: '2026-11-20T01:12:00.000Z' };

const apiMark = (n: number, status: ApiMark['status']): ApiMark => ({
  id: uuid(n), view: 'LEFT', x: 0.4, y: 0.6, damageType: 'SCRATCH', severity: 'MINOR', note: 'Rear door', status,
});

const section = (over: Partial<ConditionsSection> = {}): ConditionsSection => ({
  sectionKey: 'cust-in', role: 'CHECK_IN', locked: false, condition: null,
  baseline: {
    id: uuid(70), role: 'CHECK_OUT', diagramType: 'CAR', odometerKm: 41000, energy: 'FUEL', fuelEighths: 8, batteryPct: null, lockedAt: 'x',
    marks: [apiMark(71, 'NEW'), apiMark(72, 'PRE_EXISTING'), apiMark(73, 'RESOLVED')],
  },
  ...over,
});

const prefill = (readings: PrefillReading | null, over: Partial<PrefillSection> = {}): PrefillSection => ({
  sectionKey: 'cust-in', role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB1234A', vehicleModel: 'Altis', diagramType: 'CAR', readings, ...over,
});

const draft = (over: Partial<LocalDraft['payload']>): LocalDraft => ({
  savedAt: 1,
  payload: {
    id: CONDITION_ID, odometerKm: null, energy: 'FUEL', fuelEighths: 4, batteryPct: null, remarks: '',
    gps: { status: 'UNAVAILABLE' }, capturedAt: NOW.toISOString(), marks: [], ...over,
  },
});

const payloadOf = (args: Partial<Parameters<typeof noNewDamagePayload>[0]>) =>
  noNewDamagePayload({ conditionId: CONDITION_ID, section: section(), prefill: prefill(COLLECTED), draft: null, now: NOW, ...args });

describe('noNewDamagePayload', () => {
  it("payload carries the job's reading and the baseline marks as PRE_EXISTING", () => {
    const p = payloadOf({});
    expect(p).toMatchObject({
      id: CONDITION_ID, odometerKm: 41200, energy: 'FUEL', fuelEighths: 6, batteryPct: null,
      remarks: '', gps: { status: 'UNAVAILABLE' }, capturedAt: '2026-11-20T02:30:00.000Z',
    });
    // The resolved one is gone; the rest are carried unchanged as "already there", keyed to their origin.
    expect(p?.marks).toHaveLength(2);
    expect(p?.marks.map((m) => [m.status, m.baselineMarkId, m.view, m.x, m.y, m.damageType, m.severity, m.note])).toEqual([
      ['PRE_EXISTING', uuid(71), 'LEFT', 0.4, 0.6, 'SCRATCH', 'MINOR', 'Rear door'],
      ['PRE_EXISTING', uuid(72), 'LEFT', 0.4, 0.6, 'SCRATCH', 'MINOR', 'Rear door'],
    ]);
    expect(new Set(p?.marks.map((m) => m.id)).size).toBe(2);
    expect(p?.marks.some((m) => m.id === uuid(71) || m.id === uuid(72))).toBe(false);
  });

  it('a stage with no baseline records no marks', () => {
    expect(payloadOf({ section: section({ baseline: null }) })?.marks).toEqual([]);
  });

  it('an electric vehicle keeps its battery and no fuel', () => {
    const ev: PrefillReading = { ...COLLECTED, energy: 'EV', fuelEighths: null, batteryPct: 80 };
    expect(payloadOf({ prefill: prefill(ev) })).toMatchObject({ odometerKm: 41200, energy: 'EV', fuelEighths: null, batteryPct: 80 });
  });

  it('null without an odometer', () => {
    expect(payloadOf({ prefill: null })).toBeNull();
    expect(payloadOf({ prefill: prefill(null) })).toBeNull();
    // Fuel answered on the phone, odometer never typed and nothing known for it.
    expect(payloadOf({ prefill: null, draft: draft({ odometerKm: null }) })).toBeNull();
  });

  it("null when the only odometer is the vehicle's last on record (it asks to check the dashboard)", () => {
    const last = prefill(null, { lastOdometer: { odometerKm: 40000, capturedAt: '2026-11-01T01:00:00.000Z' } });
    expect(payloadOf({ prefill: last })).toBeNull();
    expect(payloadOf({ prefill: last, draft: draft({ odometerKm: null }) })).toBeNull();
  });

  it('null without fuel or battery', () => {
    expect(payloadOf({ prefill: prefill({ ...COLLECTED, fuelEighths: null }) })).toBeNull();
    expect(payloadOf({ prefill: prefill({ ...COLLECTED, energy: 'EV', fuelEighths: null, batteryPct: null }) })).toBeNull();
  });

  describe('Close of the car coming back on an Open-Close trip (R1)', () => {
    // Job SNB1111A goes out; the CCR's Start reading was saved with SNB1111A.
    const start = { role: 'USER' as const, checkpoint: 'START' as const, visitSeq: 1, vehicleNo: 'SNB1111A', odometer: 41_000, energy: 'FUEL' as const, fuelEighths: 6, batteryPct: null, capturedAt: '2026-12-10T01:00:00.000Z' };
    const closePrefill = (voucherPlate: string): PrefillSection | null => buildPrefill({
      template: getVoucherTemplate('rental-st-close-passenger'),
      voucherVehicleNumber: voucherPlate,
      job: { vehicleNumber: 'SNB1111A', vehicleModel: 'Altis', replacementVehicle: null, replacementVehicleModel: null, userEmail: null },
      fleet: new Map(), agreements: new Map(), readings: [start],
    }).find((s) => s.sectionKey === 'close') ?? null;
    const closeSection = section({ sectionKey: 'close' });

    it('Close of SNB2222B: no reading is prefilled, so one tap does not save the outgoing car’s odometer (sheet opens)', () => {
      const pre = closePrefill('SNB2222B');
      expect(pre?.readings).toBeNull();
      expect(payloadOf({ section: closeSection, prefill: pre })).toBeNull();
    });

    it('Close of the job’s own car keeps its reading', () => {
      const pre = closePrefill('SNB1111A');
      expect(pre?.readings).toMatchObject({ odometer: 41_000 });
      expect(payloadOf({ section: closeSection, prefill: pre })).toMatchObject({ odometerKm: 41_000, fuelEighths: 6 });
    });
  });
});
