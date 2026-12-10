import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { LatestReading } from '@/server/vehicleReadings/latest';
import { buildPrefill, platesBySection, platesFor, typedPlatesFor, selectReading, validEmail, type PrefillInput, type PrefillJob } from './prefill';

const r = (role: LatestReading['role'], checkpoint: LatestReading['checkpoint'], capturedAt: string, odometer = 100, vehicleNo: string | null = null): LatestReading => ({
  role, checkpoint, visitSeq: 1, vehicleNo, odometer, energy: 'FUEL', fuelEighths: 4, batteryPct: null, capturedAt,
});

const JOB: PrefillJob = {
  vehicleNumber: 'SNB4821K', vehicleModel: 'Toyota Hiace',
  replacementVehicle: 'GBL1234A', replacementVehicleModel: 'Old snapshot model', userEmail: null,
};

const input = (over: Partial<PrefillInput> = {}): PrefillInput => ({
  template: getVoucherTemplate('exchange-commercial'),
  voucherVehicleNumber: 'SNB4821K',
  job: JOB,
  fleet: new Map([
    ['SNB4821K', { vehicleType: 'VAN', model: 'Hiace (fleet)' }],
    ['GBL1234A', { vehicleType: 'SEDAN', model: 'Corolla Altis' }],
  ]),
  agreements: new Map([
    ['SNB4821K', { agreementNo: 'AG-001', customerEmail: 'Ops@Acme.com' }],
    ['GBL1234A', { agreementNo: 'AG-RPL', customerEmail: null }],
  ]),
  readings: [],
  ...over,
});

describe('validEmail', () => {
  it.each([
    ['ops@acme.com', 'ops@acme.com'], [' Ops@Acme.COM ', 'ops@acme.com'],
    ['not-an-email', null], ['a@b', null], ['', null], [null, null], ['x y@z.com', null],
  ])('%s → %s', (raw, out) => expect(validEmail(raw)).toBe(out));
});

describe('selectReading', () => {
  const all = [
    r('USER', 'START', '2026-10-20T01:00:00Z', 1),
    r('USER', 'COLLECTED', '2026-10-20T05:00:00Z', 2),
    r('REPLACEMENT', 'START', '2026-10-20T01:00:00Z', 3),
    r('REPLACEMENT', 'HANDOVER', '2026-10-20T02:00:00Z', 4),
    r('REPLACEMENT', 'RETURN', '2026-10-20T06:00:00Z', 5),
  ];
  const km = (spec: Parameters<typeof selectReading>[0], list = all) => selectReading(spec, list)?.odometer ?? null;

  it('CHECK_OUT replacement prefers HANDOVER, then START', () => {
    expect(km({ role: 'CHECK_OUT', vehicle: 'REPLACEMENT' })).toBe(4);
    expect(km({ role: 'CHECK_OUT', vehicle: 'REPLACEMENT' }, all.filter((x) => x.checkpoint !== 'HANDOVER'))).toBe(3);
  });

  it('CHECK_OUT primary prefers START, then COLLECTED', () => {
    expect(km({ role: 'CHECK_OUT', vehicle: 'PRIMARY' })).toBe(1);
    expect(km({ role: 'CHECK_OUT', vehicle: 'PRIMARY' }, all.filter((x) => x.checkpoint !== 'START'))).toBe(2);
  });

  it('CHECK_OUT primary takes the hand-back (USER RETURN) reading first once there is one', () => {
    const withReturn = [...all, r('USER', 'RETURN', '2026-10-22T03:00:00Z', 6)];
    expect(km({ role: 'CHECK_OUT', vehicle: 'PRIMARY' }, withReturn)).toBe(6);
    // The checklist is not a hand-back, and a replacement's RETURN is never the customer's.
    expect(km({ role: 'CHECKLIST', vehicle: 'PRIMARY' }, withReturn)).toBe(1);
    expect(km({ role: 'CHECK_OUT', vehicle: 'PRIMARY' })).toBe(1);
  });

  it('CHECK_IN replacement takes RETURN only', () => {
    expect(km({ role: 'CHECK_IN', vehicle: 'REPLACEMENT' })).toBe(5);
    expect(km({ role: 'CHECK_IN', vehicle: 'REPLACEMENT' }, all.filter((x) => x.checkpoint !== 'RETURN'))).toBeNull();
  });

  it('CHECK_IN primary takes the newest customer-vehicle reading', () => {
    expect(km({ role: 'CHECK_IN', vehicle: 'PRIMARY' })).toBe(2);
  });

  it('CHECKLIST primary behaves like CHECK_OUT', () => {
    expect(km({ role: 'CHECKLIST', vehicle: 'PRIMARY' })).toBe(1);
  });

  it('drops a reading saved with another plate than the section is about; same plate or no plate stays', () => {
    const spec = { role: 'CHECK_IN', vehicle: 'PRIMARY' } as const;
    const other = r('USER', 'START', '2026-10-21T01:00:00Z', 7, 'SNB1111A');
    expect(selectReading(spec, [other], 'SNB2222B')).toBeNull();
    expect(selectReading(spec, [other], ' snb-1111a ')?.odometer).toBe(7);
    expect(selectReading(spec, [other], null)?.odometer).toBe(7);
    expect(selectReading(spec, [...all, other], 'SNB2222B')?.odometer).toBe(2);
  });

  it('null with no readings; strips role/visit from the result', () => {
    expect(selectReading({ role: 'CHECK_OUT', vehicle: 'PRIMARY' }, [])).toBeNull();
    expect(selectReading({ role: 'CHECK_OUT', vehicle: 'PRIMARY' }, all)).toEqual({
      checkpoint: 'START', odometer: 1, energy: 'FUEL', fuelEighths: 4, batteryPct: null, capturedAt: '2026-10-20T01:00:00Z',
    });
  });
});

describe('buildPrefill', () => {
  it('exchange: customer stages are the job vehicle, replacement stages the replacement', () => {
    const sections = buildPrefill(input());
    expect(sections.map((s) => s.sectionKey)).toEqual(['cust-in', 'cust-out', 'repl-out', 'repl-in']);
    const [cust, custOut, rpl, rplIn] = sections;
    expect(custOut).toMatchObject({ role: 'CHECK_OUT', vehicle: 'PRIMARY', vehicleNumber: 'SNB4821K' });
    expect(rplIn).toMatchObject({ role: 'CHECK_IN', vehicle: 'REPLACEMENT', vehicleNumber: 'GBL1234A' });
    expect(cust).toMatchObject({
      sectionKey: 'cust-in', role: 'CHECK_IN', vehicle: 'PRIMARY', vehicleNumber: 'SNB4821K',
      vehicleModel: 'Toyota Hiace', diagramType: 'VAN', agreementNo: 'AG-001', customerEmail: 'ops@acme.com', chassisNo: null,
    });
    expect(rpl).toMatchObject({
      sectionKey: 'repl-out', role: 'CHECK_OUT', vehicle: 'REPLACEMENT', vehicleNumber: 'GBL1234A',
      vehicleModel: 'Corolla Altis', diagramType: 'CAR', agreementNo: 'AG-RPL',
      // replacement agreement has no email → falls back to the primary agreement's customer
      customerEmail: 'ops@acme.com',
    });
  });

  it('job email wins over the agreement customer; an invalid job email is skipped', () => {
    expect(buildPrefill(input({ job: { ...JOB, userEmail: 'Driver@Cust.sg' } }))[0].customerEmail).toBe('driver@cust.sg');
    expect(buildPrefill(input({ job: { ...JOB, userEmail: 'n/a' } }))[0].customerEmail).toBe('ops@acme.com');
  });

  it('bad emails everywhere → null', () => {
    const agreements = new Map([['SNB4821K', { agreementNo: 'AG-001', customerEmail: 'nope' }]]);
    expect(buildPrefill(input({ job: { ...JOB, userEmail: 'x' }, agreements }))[0].customerEmail).toBeNull();
  });

  it('no agreement → null agreement and email', () => {
    const [cust] = buildPrefill(input({ agreements: new Map() }));
    expect(cust.agreementNo).toBeNull();
    expect(cust.customerEmail).toBeNull();
  });

  it('no job: primary falls back to the voucher plate and fleet model; replacement is empty', () => {
    const [cust, , rpl] = buildPrefill(input({ job: null }));
    expect(cust).toMatchObject({ vehicleNumber: 'SNB4821K', vehicleModel: 'Hiace (fleet)', diagramType: 'VAN', readings: null });
    expect(rpl).toMatchObject({ vehicleNumber: null, vehicleModel: null, agreementNo: null });
    // no fleet row for the (absent) replacement → class fallback (commercial → van)
    expect(rpl.diagramType).toBe('VAN');
  });

  it('unknown vehicle type uses the template class', () => {
    const fleet = new Map([['SNB4821K', { vehicleType: '#N/A', model: null }]]);
    const t = getVoucherTemplate('rental-st-passenger');
    const out = buildPrefill(input({ template: t, fleet }));
    expect(out.map((s) => [s.sectionKey, s.diagramType])).toEqual([['open', 'CAR'], ['close', 'CAR']]);
  });

  it('a template without condition sections has no prefill', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(buildPrefill(input({ template: { ...t, sections: t.sections.filter((s) => !s.condition) } }))).toEqual([]);
  });

  it('attaches the selected reading per section', () => {
    const readings = [r('USER', 'START', '2026-10-20T01:00:00Z', 50000), r('REPLACEMENT', 'HANDOVER', '2026-10-20T02:00:00Z', 4100)];
    const [cust, , rpl] = buildPrefill(input({ readings }));
    expect(cust.readings?.odometer).toBe(50000);
    expect(rpl.readings?.odometer).toBe(4100);
  });
});

describe('buildPrefill — the vehicle a stage takes back', () => {
  const released: PrefillJob = { ...JOB, replacementVehicle: null, replacementVehicleModel: null };
  const stage = (over: Partial<PrefillInput>, key: string) => buildPrefill(input(over)).find((s) => s.sectionKey === key);

  it('uses the plate of the signed hand-over once the job has released the replacement', () => {
    const signedPlates = new Map([['repl-out', 'GBL1234A']]);
    expect(stage({ job: released, signedPlates }, 'repl-in')).toMatchObject({ vehicleNumber: 'GBL1234A', vehicleModel: 'Corolla Altis', diagramType: 'CAR' });
    // The hand-over stage itself still follows the job.
    expect(stage({ job: released, signedPlates }, 'repl-out')).toMatchObject({ vehicleNumber: null });
  });

  it('keeps the handed-over vehicle when the job names a different replacement now', () => {
    const swapped: PrefillJob = { ...JOB, replacementVehicle: 'SWP9999Z', replacementVehicleModel: 'Another car' };
    const back = stage({ job: swapped, signedPlates: new Map([['repl-out', 'GBL1234A']]) }, 'repl-in');
    expect(back).toMatchObject({ vehicleNumber: 'GBL1234A', vehicleModel: 'Corolla Altis' });
    // No fleet row for the plate: the job's snapshot describes the other vehicle, so no model at all.
    const unknown = stage({ job: swapped, fleet: new Map(), signedPlates: new Map([['repl-out', 'GBL1234A']]) }, 'repl-in');
    expect(unknown).toMatchObject({ vehicleNumber: 'GBL1234A', vehicleModel: null });
  });

  it('without a signed hand-over nothing changes', () => {
    expect(stage({ job: released }, 'repl-in')).toMatchObject({ vehicleNumber: null });
    expect(stage({ signedPlates: new Map([['cust-in', 'OTHER1A']]) }, 'repl-in')).toMatchObject({ vehicleNumber: 'GBL1234A' });
  });

  it('rental: Close is about the vehicle Open was signed for', () => {
    const rental = getVoucherTemplate('rental-st-commercial');
    const close = buildPrefill(input({ template: rental, job: null, voucherVehicleNumber: null, signedPlates: new Map([['open', 'SNB4821K']]) })).find((s) => s.sectionKey === 'close');
    expect(close).toMatchObject({ vehicleNumber: 'SNB4821K', diagramType: 'VAN' });
  });
});

describe('platesFor', () => {
  it('looks up the plates of signed stages too', () => {
    expect(platesFor(getVoucherTemplate('exchange-commercial'), null, { ...JOB, replacementVehicle: null }, undefined, new Map([['repl-out', ' gbl1234a ']])))
      .toEqual(['SNB4821K', 'GBL1234A']);
  });

  it('primary plus replacement only when a section needs it', () => {
    expect(platesFor(getVoucherTemplate('exchange-commercial'), null, JOB)).toEqual(['SNB4821K', 'GBL1234A']);
    expect(platesFor(getVoucherTemplate('rental-st-commercial'), null, JOB)).toEqual(['SNB4821K']);
    expect(platesFor(getVoucherTemplate('rental-st-commercial'), ' snb1k ', null)).toEqual(['SNB1K']);
    expect(platesFor(getVoucherTemplate('rental-st-commercial'), null, null)).toEqual([]);
  });
});

describe('platesBySection', () => {
  it('rental: the plate typed in details serves open and close', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(platesBySection(t, typedPlatesFor(t, { 'details.vehicleRegNo': ' SGX1234A ' }))).toEqual({ open: 'SGX1234A', close: 'SGX1234A' });
  });
  it('exchange: each vehicle keeps its own plate across its two stages', () => {
    const t = getVoucherTemplate('exchange-passenger');
    expect(platesBySection(t, typedPlatesFor(t, { 'cust-in.regNo': 'SAA1A', 'repl-out.regNo': 'SBB2B' })))
      .toEqual({ 'cust-in': 'SAA1A', 'cust-out': 'SAA1A', 'repl-out': 'SBB2B', 'repl-in': 'SBB2B' });
  });
  it('exchange: no replacement plate typed yet → null, never the customer plate', () => {
    const t = getVoucherTemplate('exchange-passenger');
    expect(platesBySection(t, typedPlatesFor(t, { 'cust-in.regNo': 'SAA1A' }))).toMatchObject({ 'repl-out': null, 'repl-in': null });
  });
});

describe('buildPrefill — a one-leg Close of another car (Open-Close trip, C1)', () => {
  // The job delivers SNB1111A (its Vehicle No.); the CCR takes SNB2222B back on this Close voucher.
  const closeLeg = getVoucherTemplate('rental-st-close-commercial');
  const tripJob: PrefillJob = { ...JOB, vehicleNumber: 'SNB1111A', vehicleModel: 'Toyota Hiace', replacementVehicle: null, replacementVehicleModel: null };
  const tripInput = (over: Partial<PrefillInput> = {}): PrefillInput => input({
    template: closeLeg,
    job: tripJob,
    voucherVehicleNumber: 'SNB2222B',
    fleet: new Map([
      ['SNB1111A', { vehicleType: 'VAN', model: 'Hiace (fleet)' }],
      ['SNB2222B', { vehicleType: 'SEDAN', model: 'Corolla Altis' }],
    ]),
    agreements: new Map([
      ['SNB1111A', { agreementNo: 'AG-OUT', customerEmail: null }],
      ['SNB2222B', { agreementNo: 'AG-BACK', customerEmail: null }],
    ]),
    ...over,
  });
  const closeOf = (over: Partial<PrefillInput> = {}) => buildPrefill(tripInput(over)).find((s) => s.sectionKey === 'close');

  it('the Close is about its own car: plate, model, diagram and agreement of SNB2222B, not the job car', () => {
    expect(closeOf()).toMatchObject({
      vehicleNumber: 'SNB2222B', vehicleModel: 'Corolla Altis', diagramType: 'CAR', agreementNo: 'AG-BACK',
    });
  });

  it('no fleet row for the car coming back → no model (never the job car’s)', () => {
    expect(closeOf({ fleet: new Map() })).toMatchObject({ vehicleNumber: 'SNB2222B', vehicleModel: null });
  });

  it('a Close of the job’s own car is unchanged (job plate and model)', () => {
    expect(closeOf({ voucherVehicleNumber: 'snb1111a' })).toMatchObject({
      vehicleNumber: 'SNB1111A', vehicleModel: 'Toyota Hiace', diagramType: 'VAN', agreementNo: 'AG-OUT',
    });
  });

  it('platesFor looks up the Close’s own car', () => {
    expect(platesFor(closeLeg, 'SNB2222B', tripJob)).toContain('SNB2222B');
  });

  describe('dashboard reading (R1): only a reading of the car this Close is about', () => {
    // The Start reading was saved with the job's car (the outgoing SNB1111A).
    const outgoingStart = r('USER', 'START', '2026-12-10T01:00:00Z', 41_000, 'SNB1111A');

    it('a Close of SNB2222B on the SNB1111A job gets no reading from the outgoing car', () => {
      expect(closeOf({ readings: [outgoingStart] })?.readings).toBeNull();
    });

    it('a reading saved with the car coming back is used', () => {
      const back = r('USER', 'RETURN', '2026-12-10T02:00:00Z', 52_000, 'snb 2222-b');
      expect(closeOf({ readings: [outgoingStart, back] })?.readings).toMatchObject({ checkpoint: 'RETURN', odometer: 52_000 });
    });

    it('a Close of the job’s own car keeps the job reading (plates compared normalised)', () => {
      expect(closeOf({ voucherVehicleNumber: 'snb1111a', readings: [outgoingStart] })?.readings).toMatchObject({ odometer: 41_000 });
    });

    it('a reading saved without a plate is unchanged (legacy rows)', () => {
      const legacy = r('USER', 'START', '2026-12-10T01:00:00Z', 39_000, null);
      expect(closeOf({ readings: [legacy] })?.readings).toMatchObject({ odometer: 39_000 });
    });
  });

  it('an Open leg still follows the job', () => {
    const open = buildPrefill(tripInput({ template: getVoucherTemplate('rental-st-open-commercial') })).find((s) => s.sectionKey === 'open');
    expect(open).toMatchObject({ vehicleNumber: 'SNB1111A', vehicleModel: 'Toyota Hiace' });
  });
});
