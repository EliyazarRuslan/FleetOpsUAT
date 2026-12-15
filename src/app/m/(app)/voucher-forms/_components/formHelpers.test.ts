import { describe, expect, it } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { headerFacts } from './voucherLegs';
import { agreementReadOnly, buildInitialFormData, findVoucherTemplate, sectionProgress, visibleSignatureSlots } from './formHelpers';

describe('findVoucherTemplate', () => {
  it('resolves the pre-open template whatever the flags say (existing records keep rendering)', () => {
    expect(findVoucherTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
  });

  it('still resolves registry templates and reports an unknown id as null', () => {
    expect(findVoucherTemplate('exchange-commercial')?.id).toBe('exchange-commercial');
    expect(findVoucherTemplate('nope')).toBeNull();
  });
});

const card = {
  vehicleNumber: 'SNB4821K',
  agreementNo: 'AG1',
  vehicleModel: 'Toyota Hiace',
  replacementVehicle: 'GBL1234A',
  replacementVehicleModel: 'Nissan NV200',
  company: 'Acme Pte Ltd',
  detailNo: 'D-1',
} as unknown as DetailingCard;

describe('buildInitialFormData', () => {
  it('rental: the hirer is the customer renting the vehicle; the named user only when the job has no customer', () => {
    const rental = getVoucherTemplate('rental-st-passenger');
    const withUser = { ...card, userName: 'Tan Ah Kow' } as DetailingCard;
    expect(buildInitialFormData(rental, withUser, 'Ahmad')['details.hirer']).toBe('Acme Pte Ltd');
    expect(buildInitialFormData(rental, { ...withUser, company: null } as DetailingCard, 'Ahmad')['details.hirer']).toBe('Tan Ah Kow');
  });

  it.each([
    ['rental-st-passenger', 'details.agreementNo'],
    ['rental-lt-close-commercial', 'details.agreementNo'],
    ['service-breakdown', 'vehicle.agreementNo'],
  ])('%s shows the job agreement in the form and masthead', (id, key) => {
    const template = getVoucherTemplate(id);
    const data = buildInitialFormData(template, card, 'Ahmad');
    expect(data[key]).toBe('AG1');
    expect(headerFacts(template, data)).toContainEqual({ label: 'Agreement', value: 'AG1' });
    expect(buildInitialFormData(template, null, 'Ahmad')[key]).toBeUndefined();
  });

  it('exchange: the replacement section prefills the replacement vehicle, not the customer one', () => {
    const data = buildInitialFormData(getVoucherTemplate('exchange-commercial'), card, 'Ahmad');
    expect(data['details.agreementNo']).toBe('AG1');
    expect(data['cust-in.regNo']).toBe('SNB4821K');
    expect(data['cust-in.model']).toBe('Toyota Hiace');
    expect(data['repl-out.regNo']).toBe('GBL1234A');
    expect(data['repl-out.model']).toBe('Nissan NV200');
  });

  it('exchange: Details name the job’s user beside the company and contact number', () => {
    const exchange = getVoucherTemplate('exchange-passenger');
    const withUser = { ...card, userName: 'Tan Ah Kow', contactNumber: '91234567' } as DetailingCard;
    const data = buildInitialFormData(exchange, withUser, 'Ahmad');
    expect(data['details.companyName']).toBe('Acme Pte Ltd');
    expect(data['details.userName']).toBe('Tan Ah Kow');
    expect(data['details.driverContact']).toBe('91234567');
    expect(buildInitialFormData(exchange, card, 'Ahmad')['details.userName']).toBeUndefined();
  });

  it('exchange: no replacement on the card leaves the replacement plate blank', () => {
    const data = buildInitialFormData(
      getVoucherTemplate('exchange-passenger'),
      { ...card, replacementVehicle: null, replacementVehicleModel: null },
      'Ahmad',
    );
    expect(data['repl-out.regNo']).toBeUndefined();
    expect(data['repl-out.model']).toBeUndefined();
  });

  it('rental sections prefill the job vehicle', () => {
    const data = buildInitialFormData(getVoucherTemplate('rental-st-commercial'), card, 'Ahmad');
    const plates = Object.entries(data).filter(([, v]) => v === 'SNB4821K').map(([k]) => k);
    expect(plates.length).toBeGreaterThan(0);
    expect(Object.values(data)).not.toContain('GBL1234A');
  });

  // 2026-11-17 01:30 UTC = 09:30 Singapore.
  const NOW = new Date('2026-11-17T01:30:00Z');

  it('a new rental has the Open date and time filled from the Singapore clock; Close stays blank', () => {
    const data = buildInitialFormData(getVoucherTemplate('rental-lt-passenger'), card, 'Ahmad', NOW);
    expect(data['open.date']).toBe('2026-11-17');
    expect(data['open.time']).toBe('09:30');
    expect(data['close.date']).toBeUndefined();
    expect(data['close.time']).toBeUndefined();
  });

  it('a new exchange stamps no stage yet (each is stamped when the CCR first works on it)', () => {
    const data = buildInitialFormData(getVoucherTemplate('exchange-passenger'), null, 'Ahmad', NOW);
    expect(Object.keys(data).filter((k) => /\.(date|time)$/.test(k))).toEqual([]);
  });

  it('manual voucher (no card) still fills CCR name', () => {
    const data = buildInitialFormData(getVoucherTemplate('exchange-commercial'), null, 'Ahmad');
    expect(data['cust-in.staff']).toBe('Ahmad');
    expect(data['repl-out.regNo']).toBeUndefined();
  });
});

describe('visibleSignatureSlots', () => {
  const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/x.png', signedAt: '2026-11-16T09:00:00' });

  it('exchange shows the slot of every stage', () => {
    const t = getVoucherTemplate('exchange-passenger');
    expect(visibleSignatureSlots(t, [sig('cust-in-customer')]).map((e) => e.slot.key))
      .toEqual(['cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer']);
  });

  it('rental shows only the active stage slot until it is signed', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(visibleSignatureSlots(t, []).map((e) => e.slot.key)).toEqual(['open-hirer']);
    expect(visibleSignatureSlots(t, [sig('open-hirer')]).map((e) => e.slot.key)).toEqual(['open-hirer', 'close-hirer']);
  });
});

describe('sectionProgress', () => {
  it('counts required fields only', () => {
    const open = getVoucherTemplate('rental-lt-passenger').sections[1];
    expect(sectionProgress(open, { 'open.date': '2026-11-16', 'open.remarks': 'x' })).toEqual({ filled: 1, total: 35, complete: false });
  });
  it('does not count a whitespace-only answer as filled', () => {
    const open = getVoucherTemplate('rental-lt-passenger').sections[1];
    expect(sectionProgress(open, { 'open.staff': '   ' }).filled).toBe(0);
  });
});

describe('buildInitialFormData — Service Breakdown Form', () => {
  const breakdown = getVoucherTemplate('service-breakdown');
  const NOW = new Date('2026-11-30T02:30:00.000Z'); // 10:30 SGT
  const pair = (over: Record<string, unknown> = {}) => ({
    workshop: 'GBS', scope: 'Accident', seq: 1, ccr: null, completed: false, unsuccessful: false, mine: false,
    started: true, startedAt: '2026-11-30T01:40:00.000Z', dispatchedAt: '2026-11-30T01:15:13.204Z',
    collected: false, returned: false, delivered: false, replacementKept: false, photos: [], ...over,
  });
  const recovery = {
    ...card, currentMileage: 175000, userName: 'Muhairi', contactNumber: '98765432', addressOfDetail: '60 Marine Drive',
    replacementDecision: null, workshopPairs: [pair()],
  } as unknown as DetailingCard;

  it('makes only the agreement read-only after the first signature', () => {
    const vehicle = breakdown.sections.find(s => s.key === 'vehicle')!;
    const fields = agreementReadOnly(vehicle).fields;
    expect(fields.filter(f => f.readOnly).map(f => f.key)).toEqual(['agreementNo']);
    expect(vehicle.fields.some(f => f.readOnly)).toBe(false);
  });

  it('fills activation from dispatch, arrival from Start and completion from now, in Singapore time', () => {
    const data = buildInitialFormData(breakdown, recovery, 'Effendy', NOW);
    expect(data['breakdown.activationDate']).toBe('2026-11-30');
    expect(data['breakdown.activationTime']).toBe('09:15');
    expect(data['response.arrivedTime']).toBe('09:40');
    expect(data['response.completedTime']).toBe('10:30');
    expect(data['breakdown.location']).toBe('60 Marine Drive');
    expect(data['signoff.staffName']).toBe('Effendy');
  });

  it("prefers the caller's own visit, else the first", () => {
    const own = { ...recovery, workshopPairs: [pair(), pair({ seq: 2, mine: true, startedAt: '2026-11-30T03:05:00.000Z' })] } as unknown as DetailingCard;
    expect(buildInitialFormData(breakdown, own, 'Effendy', NOW)['response.arrivedTime']).toBe('11:05');
  });

  it('fills the customer vehicle, mileage and the replacement that went out', () => {
    const data = buildInitialFormData(breakdown, recovery, 'Effendy', NOW);
    expect(data['vehicle.vehicleNo']).toBe('SNB4821K');
    expect(data['vehicle.model']).toBe('Toyota Hiace');
    expect(data['vehicle.mileage']).toBe('175000');
    expect(data['vehicle.customerName']).toBe('Muhairi');
    expect(data['response.replacementNo']).toBe('GBL1234A');
    expect(data['response.replacementModel']).toBe('Nissan NV200');
    const none = { ...recovery, replacementDecision: 'NONE' } as unknown as DetailingCard;
    expect(buildInitialFormData(breakdown, none, 'Effendy', NOW)).not.toHaveProperty('response.replacementNo');
  });

  it('fills the action from the vehicle outcome', () => {
    const fixed = buildInitialFormData(breakdown, recovery, 'Effendy', NOW, { code: 'RETURNED', outsourceType: null, vendor: null });
    expect(fixed['response.actionTaken']).toBe('Fixed on site');
    expect(fixed).not.toHaveProperty('response.actionDetails');
    const towed = buildInitialFormData(breakdown, recovery, 'Effendy', NOW, { code: 'OUTSOURCED', outsourceType: 'TOWING', vendor: 'ABC' });
    expect(towed['response.actionTaken']).toBe('Others');
    expect(towed['response.actionDetails']).toBe('Outsourced · Towing · ABC');
    const bare = buildInitialFormData(breakdown, recovery, 'Effendy', NOW, { code: 'OUTSOURCED', outsourceType: null, vendor: null });
    expect(bare['response.actionDetails']).toBe('Outsourced');
  });

  it('leaves times blank — never "Invalid Date" — when the job has no visit times', () => {
    const bare = { ...recovery, workshopPairs: [pair({ startedAt: null, dispatchedAt: 'garbage' })] } as unknown as DetailingCard;
    const data = buildInitialFormData(breakdown, bare, 'Effendy', NOW);
    expect(data).not.toHaveProperty('breakdown.activationDate');
    expect(data).not.toHaveProperty('breakdown.activationTime');
    expect(data).not.toHaveProperty('response.arrivedTime');
    const noPairs = buildInitialFormData(breakdown, { ...recovery, workshopPairs: [] } as unknown as DetailingCard, 'Effendy', NOW);
    expect(noPairs).not.toHaveProperty('response.arrivedTime');
  });

  it('other forms are untouched by the new prefills', () => {
    const data = buildInitialFormData(getVoucherTemplate('exchange-commercial'), recovery, 'Ahmad', NOW, { code: 'RETURNED', outsourceType: null, vendor: null });
    expect(Object.values(data)).not.toContain('Fixed on site');
  });
});
