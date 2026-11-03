import { describe, expect, it } from 'vitest';
import { sasDraftSchema, sasSignSchema, signReportSchema, SAS_SECTIONS } from './sasForm';
import { fullForm } from './__fixtures__/sasForm';

describe('SAS sections', () => {
  it('covers steps 1–5 and 7, the page-2 checklist and the office-filled insured block', () => {
    expect(SAS_SECTIONS).toEqual(['accident', 'driver', 'conditions', 'parties', 'sketch', 'checklist', 'declaration', 'insured']);
  });
});

describe('sasSignSchema (strict)', () => {
  it('accepts a complete statement and normalises plate / NRIC', () => {
    const r = sasSignSchema.parse(fullForm());
    expect(r.accident.vehicleNo).toBe('SBA1234A');
    expect(r.driver.nric).toBe('S1234567D');
  });

  it('requires every step', () => {
    const rest: Partial<ReturnType<typeof fullForm>> = fullForm();
    delete rest.sketch;
    expect(sasSignSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a bad NRIC checksum at signing', () => {
    const f = fullForm();
    f.driver.nric = 'S1234567A';
    expect(sasSignSchema.safeParse(f).success).toBe(false);
  });

  it('rejects an invalid third-party NRIC but allows it blank', () => {
    const f = fullForm();
    f.parties.thirdParties[0].driverNric = 'X';
    expect(sasSignSchema.safeParse(f).success).toBe(false);
    f.parties.thirdParties[0].driverNric = '';
    expect(sasSignSchema.safeParse(f).success).toBe(true);
  });

  it.each([
    ['conditions.injury needs ambulanceCalled', (f: ReturnType<typeof fullForm>) => { delete (f.conditions as Record<string, unknown>).ambulanceCalled; }],
    ['foreign vehicle needs its plate', (f: ReturnType<typeof fullForm>) => { f.conditions.foreignVehicle = true; }],
    ['video needs a link', (f: ReturnType<typeof fullForm>) => { delete (f.conditions as Record<string, unknown>).videoLink; }],
    ['police report needs the station', (f: ReturnType<typeof fullForm>) => { delete (f.conditions as Record<string, unknown>).policeStation; }],
    ['owning another vehicle needs its plate', (f: ReturnType<typeof fullForm>) => { delete (f.driver as Record<string, unknown>).otherVehicle; }],
    ['several vehicles need a third party', (f: ReturnType<typeof fullForm>) => { f.parties.thirdParties = []; }],
    ['PDPA notice must be acknowledged', (f: ReturnType<typeof fullForm>) => { (f.declaration as Record<string, unknown>).pdpaAcknowledged = false; }],
  ])('conditional rule: %s', (_label, mutate) => {
    const f = fullForm();
    mutate(f);
    expect(sasSignSchema.safeParse(f).success).toBe(false);
  });

  it('a single-vehicle accident may have no third party', () => {
    const f = fullForm();
    f.conditions.vehiclesInvolved = 1;
    f.parties.thirdParties = [];
    expect(sasSignSchema.safeParse(f).success).toBe(true);
  });

  it('only accepts sketch files stored under /uploads/', () => {
    const f = fullForm();
    f.sketch.url = 'https://evil.example/x.png';
    expect(sasSignSchema.safeParse(f).success).toBe(false);
  });

  it('rejects unknown keys (no smuggled fields)', () => {
    const f = fullForm() as Record<string, unknown>;
    (f.driver as Record<string, unknown>).nricEnc = 'k1.abc';
    expect(sasSignSchema.safeParse(f).success).toBe(false);
  });

  it('caps repeating groups', () => {
    const f = fullForm();
    f.conditions.passengers = Array.from({ length: 21 }, (_, i) => ({ id: `p${i}`, name: 'x', contact: '' }));
    expect(sasSignSchema.safeParse(f).success).toBe(false);
  });
});

describe('sasDraftSchema (lenient)', () => {
  it('accepts an empty draft and any subset of steps', () => {
    expect(sasDraftSchema.safeParse({}).success).toBe(true);
    expect(sasDraftSchema.safeParse({ driver: { name: 'Tan' } }).success).toBe(true);
  });

  it('accepts a half-typed NRIC (validated at signing)', () => {
    const r = sasDraftSchema.parse({ driver: { nric: 's12' } });
    expect(r.driver?.nric).toBe('S12');
  });

  it('still type-checks and bounds what is sent', () => {
    expect(sasDraftSchema.safeParse({ driver: { nric: 'S1234567D!' } }).success).toBe(false);
    expect(sasDraftSchema.safeParse({ conditions: { injury: 'yes' } }).success).toBe(false);
    expect(sasDraftSchema.safeParse({ accident: { location: 'x'.repeat(301) } }).success).toBe(false);
    expect(sasDraftSchema.safeParse({ sketch: { url: 'javascript:alert(1)' } }).success).toBe(false);
  });

  it('a complete statement is also a valid draft', () => {
    expect(sasDraftSchema.safeParse(fullForm()).success).toBe(true);
  });
});

describe('signReportSchema', () => {
  const sig = { url: '/uploads/accidents/sig-driver.png', sha256: 'a'.repeat(64) };

  it('needs the driver signature and the witnessing CCR', () => {
    expect(signReportSchema.safeParse({ driver: sig, witness: { name: 'CCR Ahmad' } }).success).toBe(true);
    expect(signReportSchema.safeParse({ witness: { name: 'CCR Ahmad' } }).success).toBe(false);
  });

  it('policyholder signature is optional; urls must be uploads and hashes hex', () => {
    expect(signReportSchema.safeParse({ driver: sig, policyholder: sig, witness: { name: 'A' } }).success).toBe(true);
    expect(signReportSchema.safeParse({ driver: { ...sig, url: '/etc/passwd' }, witness: { name: 'A' } }).success).toBe(false);
    expect(signReportSchema.safeParse({ driver: { ...sig, sha256: 'zz' }, witness: { name: 'A' } }).success).toBe(false);
  });
});

describe('paper parity (GIA SAS vJun2022)', () => {
  it('weather / road "others" carry their text, required when signing', () => {
    const f = fullForm() as Omit<ReturnType<typeof fullForm>, 'conditions'> & { conditions: Record<string, unknown> };
    f.conditions.weather = 'OTHER';
    expect(sasSignSchema.safeParse(f).success).toBe(false);
    f.conditions.weatherOther = 'Haze';
    f.conditions.roadSurface = 'OTHER';
    expect(sasSignSchema.safeParse(f).success).toBe(false);
    f.conditions.roadSurfaceOther = 'Sand on road';
    expect(sasSignSchema.safeParse(f).success).toBe(true);
  });

  it('passengers keep gender; injured keep vehicle and ambulance', () => {
    const f = fullForm();
    const r = sasSignSchema.parse({
      ...f,
      conditions: { ...f.conditions, passengers: [{ ...f.conditions.passengers[0], gender: 'FEMALE' }] },
      parties: { ...f.parties, injured: [{ ...f.parties.injured[0], vehicle: 'SKA9876B', ambulance: true }] },
    });
    expect(r.conditions.passengers?.[0].gender).toBe('FEMALE');
    expect(r.parties.injured?.[0]).toMatchObject({ vehicle: 'SKA9876B', ambulance: true });
  });

  it('insured block holds the paper fields (contact, make/model, claiming, workshop) and stays optional', () => {
    const insured = {
      registeredOwner: 'Goldbell Car Rental', roc: '199900000A', email: 'claims@example.com', phone: '6123 4567',
      makeModel: 'Toyota Hiace', claiming: 'THIRD_PARTY', workshopName: 'ABC Motor', insurer: 'MSIG', coverage: 'COMPREHENSIVE', policyNo: 'P-1',
    };
    expect(sasSignSchema.safeParse({ ...fullForm(), insured }).success).toBe(true);
    expect(sasDraftSchema.safeParse({ insured: { claiming: 'NOPE' } }).success).toBe(false);
  });

  it('checklist (page 2) and the overflow box are optional free text / yes-no', () => {
    const checklist = { photosByWorkshop: true, icDlCopy: false, companyStampNeeded: true, insuranceCert: false, remarks: 'Stamp at office' };
    const f = { ...fullForm(), checklist, parties: { ...fullForm().parties, notes: '3rd vehicle: SLA1A, driver Bob' } };
    expect(sasSignSchema.safeParse(f).success).toBe(true);
    expect(sasSignSchema.safeParse(fullForm()).success).toBe(true);
  });
});
