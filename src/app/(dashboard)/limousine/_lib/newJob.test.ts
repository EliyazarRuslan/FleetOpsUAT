import { describe, expect, it } from 'vitest';
import { composeBookingNotes, noAdditionalItems, parseLimousineNotes } from '@/lib/limousineTrip';
import { limousineHeaderLines } from '@/server/limousineJobs';
import { assignmentStatusOf, buildNewJob, emptyNewJobAccount, newJobFromSaved, stopOf, vehicleTypeOfCar, type NewJobAccount, type RouteStep } from './newJob';

const step = (over: Partial<RouteStep>): RouteStep => ({
  id: Math.random().toString(36), type: 'Pickup', locationType: 'Address', pickupDate: '2026-11-20', pickupTime: '0900', dropoffTime: '',
  description: '', postal: '', street: '', airportName: '', flight: '', eta: '', notes: '', ...over,
});

const account = (over: Partial<NewJobAccount> = {}): NewJobAccount => ({
  ...emptyNewJobAccount(),
  account: { id: '11111111-1111-1111-1111-111111111111', name: 'ACME' },
  vehicleType: 'E-Class',
  ...over,
});

describe('stopOf', () => {
  it('stores an airport step as "name · flight"', () => {
    expect(stopOf(step({ locationType: 'Airport', airportName: ' Changi  Airport ', flight: 'sq 321' })))
      .toEqual({ locationType: 'AIRPORT', detail: 'Changi Airport · SQ321' });
  });
  it('joins an address step into one line', () => {
    expect(stopOf(step({ description: 'Hotel lobby', street: '10 Bayfront Ave', postal: '018956' })))
      .toEqual({ locationType: 'NON_AIRPORT', detail: 'Hotel lobby — 10 Bayfront Ave Singapore 018956' });
  });
});

describe('vehicleTypeOfCar', () => {
  it('links each In-House car to its Vehicle Type', () => {
    expect(vehicleTypeOfCar('PD2026C')).toBe('13-Seater');
    expect(vehicleTypeOfCar('PD2757B')).toBe('13-Seater');
    expect(vehicleTypeOfCar('pd2971z')).toBe('13-Seater');
    expect(vehicleTypeOfCar('SNZ 1071K')).toBe('AVF/D9');
    expect(vehicleTypeOfCar('SNZ1119H')).toBe('AVF/D9');
    expect(vehicleTypeOfCar('SPD1767D')).toBe('NVE');
    expect(vehicleTypeOfCar('SXX1234A')).toBeNull();
  });
});

describe('assignmentStatusOf', () => {
  it('is Assigned once In-House driver, car and vehicle type are set', () => {
    expect(assignmentStatusOf(account())).toBe('Unassigned');
    expect(assignmentStatusOf(account({ driver: 'Ali', car: 'SBA1234A' }))).toBe('Assigned');
  });
  it('is Farm-Out Assigned with a subcon and vehicle type', () => {
    expect(assignmentStatusOf(account({ assignmentType: 'FARM_OUT', subcon: { id: 's', name: 'Top Limo' } }))).toBe('Farm-Out Assigned');
  });
});

describe('buildNewJob', () => {
  const transfer = { serviceType: 'Transfer' as const, steps: [step({ description: 'MBS' }), step({ type: 'Drop-off', description: 'Changi', dropoffTime: '1000' })] };

  it('needs an account and a route', () => {
    const result = buildNewJob({ ...emptyNewJobAccount() }, { serviceType: 'Transfer', steps: [] }, noAdditionalItems);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(['Pick an account.', 'Add at least one route step (Create under Route Information).']);
  });

  it('builds a Transfer booking with the Farm-Out subcon as its source', () => {
    const result = buildNewJob(account({ assignmentType: 'FARM_OUT', subcon: { id: 's', name: 'Top Limo' } }), transfer, noAdditionalItems);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body).toMatchObject({
      customerName: 'ACME', serviceType: 'TRANSFER', pickupDate: '2026-11-20', pickupTime: '09:00', dropoffTime: '10:00',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'MBS' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Changi' }],
      jobType: 'OUTSOURCE', sourceName: 'Top Limo', vehicleType: 'E-Class',
    });
    expect(result.fare).toMatchObject({ serviceType: 'TRANSFER', pickupTime: '09:00', dropoffTime: null, vehicleType: 'E-Class' });
  });

  it('needs a Drop-off on a Transfer', () => {
    const result = buildNewJob(account(), { serviceType: 'Transfer', steps: [step({ description: 'MBS' })] }, noAdditionalItems);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContain('A Transfer needs a Drop-off step.');
  });

  it('ends a Disposal at the last DO time, rolling past midnight', () => {
    const result = buildNewJob(account(), {
      serviceType: 'Disposal',
      steps: [step({ description: 'MBS', pickupTime: '2200' }), step({ type: 'Stop', description: 'Clarke Quay', pickupTime: '2300', dropoffTime: '0130' })],
    }, noAdditionalItems);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body).toMatchObject({ dropoffDate: '2026-11-21', dropoffTime: '01:30', dropoffs: [] });
    expect((result.body.pickups as unknown[]).length).toBe(2);
    expect(result.fare).toMatchObject({ dropoffDate: '2026-11-21', dropoffTime: '01:30' });
  });

  it('keeps booked-by, PO ref and wait steps in the notes', () => {
    const result = buildNewJob(account({ bookedBy: { name: 'Phoebe', phone: '+6560000003', email: '' }, poClientRef: 'PO-9' }), {
      serviceType: 'Transfer',
      steps: [...transfer.steps, step({ type: 'Wait', pickupTime: '1000', dropoffTime: '1030', notes: 'Lunch' })],
    }, noAdditionalItems);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body.notes).toBe('Booked by: Phoebe · +6560000003\nPO/Client Ref: PO-9\nStep 3 Wait: 2026-11-20 1000–1030 — Lunch');
  });

  it('rejects a passenger phone the server would reject', () => {
    const result = buildNewJob(account({ passenger: { name: 'Jo', phone: '12', email: '' } }), transfer, noAdditionalItems);
    expect(result.ok).toBe(false);
  });
});

describe('newJobFromSaved (Edit Details)', () => {
  const save = (a: NewJobAccount, route: Parameters<typeof buildNewJob>[1], extras = {}) => {
    const built = buildNewJob(a, route, noAdditionalItems, extras);
    if (!built.ok) throw new Error(built.errors.join(' '));
    const b = built.body as Record<string, unknown>;
    const parsed = parseLimousineNotes(composeBookingNotes(limousineHeaderLines(b as never), b.notes as string | undefined));
    return { built, parsed };
  };

  it('reopens a saved Farm-Out Transfer with the same fields, and saves it back unchanged', () => {
    const a = account({
      assignmentType: 'FARM_OUT', subcon: { id: 's', name: 'Top Limo' },
      bookedBy: { name: 'Phoebe', phone: '+6560000003', email: 'p@example.invalid' },
      passenger: { name: 'Jo', phone: '+6591234567', email: 'jo@example.invalid' }, poClientRef: 'PO-9',
    });
    const route = {
      serviceType: 'Transfer' as const,
      steps: [
        step({ locationType: 'Airport', airportName: 'Changi Airport', flight: 'SQ321', eta: '08:40 (estimated)', notes: 'Meet at belt 5' }),
        step({ type: 'Wait', pickupTime: '0930', dropoffTime: '0945', notes: 'Coffee' }),
        step({ type: 'Drop-off', description: 'Hotel', street: '10 Bayfront Ave', postal: '018956', dropoffTime: '1000' }),
      ],
    };
    const { built, parsed } = save(a, route, { otherNotes: 'VIP' });
    const back = newJobFromSaved(parsed, '2026-11-20', null);
    expect(back.account).toMatchObject({ assignmentType: 'FARM_OUT', subconName: 'Top Limo', vehicleType: 'E-Class', poClientRef: 'PO-9', bookedBy: a.bookedBy, passenger: a.passenger });
    expect(back.route.steps.map((s) => s.type)).toEqual(['Pickup', 'Wait', 'Drop-off']);
    expect(back.route.steps[0]).toMatchObject({ airportName: 'Changi Airport', flight: 'SQ321', notes: 'Meet at belt 5', eta: '08:40 (estimated)' });
    expect(back.route.steps[2]).toMatchObject({ description: 'Hotel', street: '10 Bayfront Ave', postal: '018956', dropoffTime: '1000' });
    expect(back.extras.otherNotes).toBe('VIP');
    const again = buildNewJob({ ...a, subcon: { id: 's', name: back.account.subconName } }, back.route, noAdditionalItems, back.extras);
    expect(again.ok && again.body).toEqual(built.body);
  });

  it('keeps an older job\'s free-text notes, Peak Event and Malaysia Disposal', () => {
    const parsed = parseLimousineNotes([
      'Service type: Disposal', 'Pickup time: 22:00', 'Dropoff time: 02:00', 'Malaysia disposal: Johor Bahru', 'Peak event period: Yes',
      'Pickup: Airport — SIN · T3 · SQ321', '', 'Route via ECP',
    ].join('\n'));
    const back = newJobFromSaved(parsed, '2026-11-20', '2026-11-23');
    expect(parsed.peakEvent).toBe(true);
    expect(parsed.malaysiaDestination).not.toBeNull();
    expect(back.extras).toEqual({ peakEvent: true, malaysiaDestination: parsed.malaysiaDestination, otherNotes: 'Route via ECP' });
    expect(back.route.steps[0]).toMatchObject({ airportName: 'SIN T3', flight: 'SQ321' });
    // A multi-day Disposal keeps its start and gets a closing Wait step on the end date.
    expect(back.route.steps.map((s) => s.type)).toEqual(['Pickup', 'Wait']);
    const rebuilt = buildNewJob(account(), back.route, noAdditionalItems, back.extras);
    expect(rebuilt.ok && rebuilt.body).toMatchObject({
      pickupDate: '2026-11-20', pickupTime: '22:00', dropoffDate: '2026-11-23', dropoffTime: '02:00', peakEvent: true, malaysiaDestination: parsed.malaysiaDestination,
    });
  });
});

describe('In-House mileage', () => {
  const transfer = { serviceType: 'Transfer' as const, steps: [step({ description: 'MBS' }), step({ type: 'Drop-off', description: 'Changi', dropoffTime: '1000' })] };
  const build = (over: Partial<NewJobAccount>) => buildNewJob(account(over), transfer, noAdditionalItems);

  it('sends whole-number start / end mileage for an In-House job, and stores them in the notes header', () => {
    const result = build({ assignmentType: 'IN_HOUSE', driver: 'Ali', car: 'SNZ1071K', startMileage: '12345', endMileage: '12410' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body).toMatchObject({ jobType: 'IN_HOUSE', startMileage: 12345, endMileage: 12410 });
    const notes = composeBookingNotes(limousineHeaderLines(result.body as Parameters<typeof limousineHeaderLines>[0]), 'Free text');
    expect(notes).toContain('Start mileage: 12345\nEnd mileage: 12410');
    const parsed = parseLimousineNotes(notes);
    expect([parsed.startMileage, parsed.endMileage, parsed.notes]).toEqual([12345, 12410, 'Free text']);
  });

  it('leaves blank readings out, and ignores mileage on a Farm-Out job', () => {
    const blank = build({ startMileage: '', endMileage: '' });
    expect(blank.ok && ('startMileage' in blank.body || 'endMileage' in blank.body)).toBe(false);
    const farmOut = build({ assignmentType: 'FARM_OUT', subcon: { id: 's', name: 'Top Limo' }, startMileage: '100', endMileage: '50' });
    expect(farmOut.ok).toBe(true);
    if (farmOut.ok) expect(farmOut.body).not.toHaveProperty('startMileage');
  });

  it('rejects non-integers and an end below the start', () => {
    const decimal = build({ startMileage: '12.5' });
    expect(decimal.ok ? [] : decimal.errors).toContain('Starting mileage must be a whole number.');
    const backwards = build({ startMileage: '500', endMileage: '499' });
    expect(backwards.ok ? [] : backwards.errors).toContain('End mileage cannot be less than the starting mileage.');
  });

  it('reads saved mileage back into Edit Details', () => {
    const notes = composeBookingNotes(limousineHeaderLines({
      serviceType: 'TRANSFER', pickupTime: '09:00', pickups: [{ locationType: 'NON_AIRPORT', detail: 'MBS' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'Changi' }],
      jobType: 'IN_HOUSE', driverName: 'Ali', vehicleName: 'SNZ1071K', vehicleType: 'AVF/D9', startMileage: 0, endMileage: 88,
    }), undefined);
    const saved = newJobFromSaved(parseLimousineNotes(notes), '2026-11-20', null);
    expect([saved.account.startMileage, saved.account.endMileage]).toEqual(['0', '88']);
  });
});
