import { describe, expect, it } from 'vitest';
import {
  calculateFare, centsToAmount, disposalBilledHours, disposalHoursUsed, emptyRateValues, isBlankRate, isMidnightPickup,
  cleanRateFieldInput, isRateFieldValueValid, isRateValueValid, RATE_FIELDS, rateKeyOf, type FareInput, type RateValues,
  calculateChauffeurFare, calculateChauffeurJob, chauffeurBandAt, chauffeurBilledMinutes, hrsMins, type ChauffeurRates, type MalaysiaRates,
  calculateAdditionalItems, withAdditionalItems, type AdditionalCharge,
} from './limousineRates';

// E-Class row: airport 100, standard 90, disposal 90/h, midnight 25, extra 20.
const eClass: RateValues = { transferAirportRate: '100.00', transferRate: '90.00', disposalHourlyRate: '90.00', minDisposalHours: '', midnightSurcharge: '25.00', extraStopRate: '20.00' };
const airport = { locationType: 'AIRPORT' as const, detail: 'SIN · T3 · SQ321' };
const place = (detail = 'MBS') => ({ locationType: 'NON_AIRPORT' as const, detail });

const D = '2026-09-26';
const job = (over: Partial<FareInput>): FareInput => ({ serviceType: 'TRANSFER', pickupDate: D, pickupTime: '12:00', dropoffDate: null, dropoffTime: null, pickups: [], dropoffs: [], ...over });
const transfer = (over: Partial<FareInput>) => job({ serviceType: 'TRANSFER', ...over });
const disposal = (over: Partial<FareInput>) => job({ serviceType: 'DISPOSAL', dropoffDate: D, ...over });

describe('fare rules', () => {
  it('midnight window is 2300–0659 inclusive', () => {
    for (const t of ['23:00', '00:00', '03:15', '06:59']) expect(isMidnightPickup(t)).toBe(true);
    for (const t of ['07:00', '12:34', '22:59']) expect(isMidnightPickup(t)).toBe(false);
  });
  it('disposal hours run pickup date+time → dropoff date+time, across days', () => {
    expect(disposalHoursUsed(D, '12:00', D, '15:12')).toBeCloseTo(3.2);
    expect(disposalHoursUsed(D, '22:00', '2026-09-27', '02:00')).toBe(4);
    expect(disposalHoursUsed(D, '09:00', '2026-09-28', '09:00')).toBe(48);
  });
  it('reads a pre-dropoff-date overnight job (same date, earlier time) as next day', () => {
    expect(disposalHoursUsed(D, '22:00', D, '02:00')).toBe(4);
    expect(disposalHoursUsed(D, '22:00', null, '02:00')).toBe(4);
  });
  it('bills whole hours rounded up, floor 3', () => {
    expect(disposalBilledHours(3.2)).toBe(4);
    expect(disposalBilledHours(1.6)).toBe(3);
    expect(disposalBilledHours(3)).toBe(3);
  });
});

describe('calculateFare', () => {
  it('Transfer from an airport pickup → airport rate; otherwise standard', () => {
    expect(calculateFare(transfer({ pickupTime: '12:00', pickups: [airport], dropoffs: [place()] }), eClass)).toMatchObject({ ok: true, totalCents: 10000 });
    expect(calculateFare(transfer({ pickupTime: '12:00', pickups: [place()], dropoffs: [airport] }), eClass)).toMatchObject({ ok: true, totalCents: 9000 });
  });
  it('adds extra locations and the midnight surcharge', () => {
    const r = calculateFare(transfer({ pickupTime: '23:30', pickups: [airport, place('A')], dropoffs: [place('B'), place('C')] }), eClass);
    expect(r.ok && r.lines.map((l) => [l.chargeType, l.cents])).toEqual([['BASE_FARE', 10000], ['EXTRA_STOP', 4000], ['MIDNIGHT_SURCHARGE', 2500]]);
  });
  it('Disposal: ceil hours × hourly, minimum 3h, plus extras and midnight', () => {
    const stops = { pickups: [airport], dropoffs: [place()] };
    expect(calculateFare(disposal({ ...stops, pickupTime: '12:00', dropoffTime: '15:12' }), eClass)).toMatchObject({ ok: true, totalCents: 4 * 9000 });
    expect(calculateFare(disposal({ ...stops, pickupTime: '12:00', dropoffTime: '13:36' }), eClass)).toMatchObject({ ok: true, totalCents: 3 * 9000 });
    const r = calculateFare(disposal({ pickupTime: '23:00', dropoffDate: '2026-09-27', dropoffTime: '03:00', pickups: [place('A'), place('B')], dropoffs: [place('C')] }), eClass);
    expect(r).toMatchObject({ ok: true, totalCents: 4 * 9000 + 2000 + 2500 });
    expect(r.ok && r.lines[0].description).toBe('Disposal 2300hrs – 27 Sep 2026 0300hrs (4 hrs) → 4 hrs × S$90');
  });
  it('a multi-day Disposal bills every hour', () => {
    expect(calculateFare(disposal({ pickupTime: '09:00', dropoffDate: '2026-09-27', dropoffTime: '10:30', pickups: [place()], dropoffs: [place()] }), eClass))
      .toMatchObject({ ok: true, totalCents: 26 * 9000 });
  });
  it('explains what is missing instead of guessing', () => {
    expect(calculateFare(transfer({ pickupTime: '12:00', pickups: [airport], dropoffs: [place()] }), { ...eClass, transferAirportRate: '' }))
      .toEqual({ ok: false, error: 'No "Transfer Pickup at airport" rate in the matrix for this vehicle type.' });
    expect(calculateFare(disposal({ pickupTime: '12:00', dropoffTime: null, pickups: [place()], dropoffs: [place()] }), eClass))
      .toEqual({ ok: false, error: 'Disposal jobs need a dropoff time to calculate.' });
  });
  it('names extra pickups and extra dropoffs separately, and shows hours + minutes', () => {
    const r = calculateFare(transfer({ pickupTime: '12:00', pickups: [airport], dropoffs: [place('B'), place('C')] }), eClass);
    expect(r.ok && r.lines[1].description).toBe('1 extra dropoff × S$20');
    const both = calculateFare(transfer({ pickupTime: '12:00', pickups: [airport, place('A'), place('Z')], dropoffs: [place('B'), place('C')] }), eClass);
    expect(both.ok && both.lines[1]).toMatchObject({ description: '2 extra pickups + 1 extra dropoff × S$20', cents: 6000 });
    const disp = calculateFare(disposal({ pickupTime: '12:00', dropoffTime: '15:12', pickups: [place()], dropoffs: [place()] }), eClass);
    expect(disp.ok && disp.lines[0].description).toBe('Disposal 1200hrs – 1512hrs (3 hrs 12 mins) → 4 hrs × S$90');
    expect([hrsMins(192), hrsMins(180), hrsMins(45), hrsMins(60), hrsMins(61)]).toEqual(['3 hrs 12 mins', '3 hrs', '45 mins', '1 hr', '1 hr 1 min']);
  });
  it('formats cents as charge-line amounts', () => {
    expect(centsToAmount(16500)).toBe('165.00');
    expect(centsToAmount(7)).toBe('0.07');
  });
});

describe('Peak Event Period pricing', () => {
  // A Peak Event rates row (the caller passes it instead of the standard row).
  const peakEClass: RateValues = { transferAirportRate: '130.00', transferRate: '120.00', disposalHourlyRate: '120.00', minDisposalHours: '', midnightSurcharge: '30.00', extraStopRate: '25.00' };
  it('bills a Peak Event Disposal at least 4 hours, at the peak row rates', () => {
    const r = calculateFare(disposal({ peakEvent: true, pickupTime: '12:00', dropoffTime: '15:00', pickups: [place()], dropoffs: [place()] }), peakEClass);
    expect(r.ok && r.lines[0]).toEqual({ chargeType: 'BASE_FARE', cents: 4 * 12000, description: 'Disposal (Peak Event) 1200hrs – 1500hrs (3 hrs; minimum 4 hrs) → 4 hrs × S$120' });
    // A normal Disposal of the same 3 hours keeps the 3-hour minimum.
    expect(calculateFare(disposal({ pickupTime: '12:00', dropoffTime: '15:00', pickups: [place()], dropoffs: [place()] }), eClass)).toMatchObject({ totalCents: 3 * 9000 });
    // Longer than 4h: hours rounded up as usual.
    expect(calculateFare(disposal({ peakEvent: true, pickupTime: '12:00', dropoffTime: '17:20', pickups: [place()], dropoffs: [place()] }), peakEClass)).toMatchObject({ totalCents: 6 * 12000 });
  });
  it('tags a Peak Event Transfer and uses the peak extras and midnight surcharge', () => {
    const r = calculateFare(transfer({ peakEvent: true, pickupTime: '23:30', pickups: [airport, place('A')], dropoffs: [place('B')] }), peakEClass);
    expect(r.ok && r.lines.map((l) => [l.description, l.cents])).toEqual([
      ['Transfer — pickup at airport (Peak Event)', 13000],
      ['1 extra pickup × S$25', 2500],
      ['Pickup at 2330hrs (2300–0659hrs)', 3000],
    ]);
  });
  it('names the Peak Event matrix when a peak rate is missing', () => {
    expect(calculateFare(transfer({ peakEvent: true, pickupTime: '12:00', pickups: [place()], dropoffs: [place()] }), { ...peakEClass, transferRate: '' }))
      .toEqual({ ok: false, error: 'No "Transfer Standard" rate in the Peak Event rates matrix for this vehicle type.' });
  });
});

describe('additional items pricing', () => {
  const area = 'Woodlands, Jurong Island, Shipyards, Tuas, Airbase and Naval Base';
  const table: AdditionalCharge[] = [
    { id: '1', code: 'BOOSTER_SEAT', item: 'Booster seat (per seat)', charge: '10.00', description: '' },
    { id: '2', code: 'BABY_SEAT', item: 'Baby seat (per seat)', charge: '20.00', description: '' },
    { id: '3', code: 'OUTSIDE_CITY_LARGE', item: 'Outside city — 23/44', charge: '25.00', description: area },
    { id: '4', code: 'OUTSIDE_CITY_STANDARD', item: 'Outside city — others', charge: '15.00', description: area },
  ];
  it('charges seats per seat and the outside-city rate by vehicle size', () => {
    const r = calculateAdditionalItems({ boosterSeats: 2, babySeats: 1, outsideCity: true }, 'V-Class', table);
    expect(r.ok && r.lines).toEqual([
      { chargeType: 'ADDITIONAL_ITEM', description: '2 booster seats × S$10', cents: 2000 },
      { chargeType: 'ADDITIONAL_ITEM', description: '1 baby seat × S$20', cents: 2000 },
      { chargeType: 'ADDITIONAL_ITEM', description: `Pick-up or drop-off outside city area\n${area}`, cents: 1500 },
    ]);
    expect(calculateAdditionalItems({ boosterSeats: 0, babySeats: 0, outsideCity: true }, '44-Seater', table))
      .toMatchObject({ ok: true, totalCents: 2500, lines: [{ description: `Pick-up or drop-off outside city area (44-Seater)\n${area}` }] });
  });
  it('adds nothing when no items are set, and appends to a fare', () => {
    expect(calculateAdditionalItems({ boosterSeats: 0, babySeats: 0, outsideCity: false }, 'V-Class', table)).toEqual({ ok: true, lines: [], totalCents: 0 });
    const fare = calculateFare(transfer({ pickupTime: '12:00', pickups: [airport], dropoffs: [place()] }), eClass);
    expect(withAdditionalItems(fare, { boosterSeats: 1, babySeats: 0, outsideCity: false }, 'E-Class', table)).toMatchObject({ ok: true, totalCents: 10000 + 1000 });
  });
  it('explains a missing additional charge', () => {
    expect(calculateAdditionalItems({ boosterSeats: 0, babySeats: 2, outsideCity: false }, 'V-Class', table.filter((c) => c.code !== 'BABY_SEAT')))
      .toEqual({ ok: false, error: 'No "Baby seat" charge in General rates → Additional charges.' });
  });
});

describe('Malaysia Disposal pricing', () => {
  const my: MalaysiaRates = {
    JOHOR_BAHRU: { minHours: '6', rate: '105.00' }, MALACCA: { minHours: '10', rate: '105.00' },
    KUALA_LUMPUR: { minHours: '16', rate: '105.00' }, OTHERS: { minHours: '', rate: '105.00' },
  };
  const trip = (over: Partial<FareInput>) => disposal({ pickupTime: '08:00', pickups: [place()], dropoffs: [place()], ...over });

  it('bills the destination minimum when the job is shorter', () => {
    // JB, 0800 → 1200 = 4h → 6h minimum × S$105 (replaces the vehicle Disposal rate).
    const r = calculateFare(trip({ malaysiaDestination: 'JOHOR_BAHRU', dropoffTime: '12:00' }), eClass, { malaysiaRates: my });
    expect(r.ok && r.lines[0]).toEqual({ chargeType: 'BASE_FARE', cents: 6 * 10500, description: 'Malaysia Disposal — Johor Bahru 0800hrs – 1200hrs (4 hrs; minimum 6 hrs) → 6 hrs × S$105' });
  });
  it('bills ceil(hours used) once past the minimum', () => {
    // KL, 0800 → next day 0130 = 17.5h → 18h.
    expect(calculateFare(trip({ malaysiaDestination: 'KUALA_LUMPUR', dropoffDate: '2026-09-27', dropoffTime: '01:30' }), eClass, { malaysiaRates: my }))
      .toMatchObject({ ok: true, totalCents: 18 * 10500 });
  });
  it('Malacca minimum is 10 hours; Others falls back to the 3-hour Disposal minimum', () => {
    expect(calculateFare(trip({ malaysiaDestination: 'MALACCA', dropoffTime: '09:00' }), eClass, { malaysiaRates: my })).toMatchObject({ totalCents: 10 * 10500 });
    expect(calculateFare(trip({ malaysiaDestination: 'OTHERS', dropoffTime: '09:00' }), eClass, { malaysiaRates: my })).toMatchObject({ totalCents: 3 * 10500 });
  });
  it('still adds extra locations and the midnight surcharge from the vehicle row', () => {
    const r = calculateFare(trip({ malaysiaDestination: 'JOHOR_BAHRU', pickupTime: '23:30', dropoffDate: '2026-09-27', dropoffTime: '06:00', pickups: [place('A'), place('B')] }), eClass, { malaysiaRates: my });
    expect(r.ok && r.lines.map((l) => [l.chargeType, l.cents])).toEqual([['BASE_FARE', 7 * 10500], ['EXTRA_STOP', 2000], ['MIDNIGHT_SURCHARGE', 2500]]);
  });
  it('never adds the Entering Malaysia charge unless the job is also Chauffeur-Only', () => {
    // Malacca, 0900 → 1500, not chauffeur → base fare only (10h minimum × S$105), no Entering Malaysia.
    const r = calculateFare(trip({ malaysiaDestination: 'MALACCA', pickupTime: '09:00', dropoffTime: '15:00' }), eClass, { malaysiaRates: my });
    expect(r.ok && r.lines.map((l) => [l.chargeType, l.cents])).toEqual([['BASE_FARE', 10 * 10500]]);
    expect(r.ok && r.lines.some((l) => /Malaysia/.test(l.description) && l.chargeType !== 'BASE_FARE')).toBe(false);
  });
  it('explains a missing Malaysia rate', () => {
    expect(calculateFare(trip({ malaysiaDestination: 'MALACCA', dropoffTime: '12:00' }), eClass, { malaysiaRates: { ...my, MALACCA: { minHours: '10', rate: '' } } }))
      .toEqual({ ok: false, error: 'No Malaysia Disposal rate set for Malacca in General rates.' });
  });
});

describe('chauffeur-only pricing', () => {
  const rates: ChauffeurRates = { CHAUFFEUR_DAY: '45.00', CHAUFFEUR_NIGHT: '55.00', CHAUFFEUR_WEEKEND_PH: '80.00' };
  const none = new Set<string>();
  const ch = (over: Partial<FareInput>) => job({ serviceType: 'DISPOSAL', chauffeurOnly: true, pickups: [place()], dropoffs: [place()], ...over });

  it('bands by time on weekdays: 0700–2259 day, 2300–0659 night', () => {
    // 2026-10-07 is a Wednesday.
    expect(chauffeurBandAt('2026-10-07', 7 * 60, none)).toBe('CHAUFFEUR_DAY');
    expect(chauffeurBandAt('2026-10-07', 22 * 60 + 59, none)).toBe('CHAUFFEUR_DAY');
    expect(chauffeurBandAt('2026-10-07', 23 * 60, none)).toBe('CHAUFFEUR_NIGHT');
    expect(chauffeurBandAt('2026-10-07', 6 * 60 + 59, none)).toBe('CHAUFFEUR_NIGHT');
  });
  it('a weekend or public-holiday date is the weekend/PH rate all day', () => {
    expect(chauffeurBandAt('2026-10-10', 12 * 60, none)).toBe('CHAUFFEUR_WEEKEND_PH'); // Saturday
    expect(chauffeurBandAt('2026-10-11', 3 * 60, none)).toBe('CHAUFFEUR_WEEKEND_PH'); // Sunday 0300
    expect(chauffeurBandAt('2026-11-09', 3 * 60, new Set(['2026-11-09']))).toBe('CHAUFFEUR_WEEKEND_PH'); // PH Monday, even at night
  });
  it('is one Chauffeur line: the total as the amount, the breakdown per band in the description', () => {
    // The screenshot job: Thu 31 Dec 2026 0515 → Fri 1 Jan 2027 0815 (27h), 1 Jan a public holiday.
    const r = calculateChauffeurFare(ch({ pickupDate: '2026-12-31', pickupTime: '05:15', dropoffDate: '2027-01-01', dropoffTime: '08:15' }), rates, new Set(['2027-01-01']));
    expect(r.ok && r.lines).toEqual([{
      chargeType: 'CHAUFFEUR',
      // Per minute, so each band switches exactly at 0700 / 2300 / midnight.
      cents: 72000 + 15125 + 66000,
      description: [
        'Weekday non-midnight: 16 hrs × S$45/hr = S$720',
        '31 Dec 2026 0700hrs – 2300hrs (16 hrs)',
        '',
        'Weekday midnight: 2 hrs 45 mins × S$55/hr = S$151.25',
        '31 Dec 2026 0515hrs – 0700hrs (1 hr 45 mins)',
        '31 Dec 2026 2300hrs – 1 Jan 2027 0000hrs (1 hr)',
        '',
        'Weekend / Public holiday: 8 hrs 15 mins × S$80/hr = S$660',
        '1 Jan 2027 0000hrs – 0815hrs (8 hrs 15 mins)',
      ].join('\n'),
    }]);
    expect(r).toMatchObject({ totalCents: 153125 });
  });
  it('bills at least 8 hours, each minute banded by when it falls', () => {
    // Wed 2100 → Thu 0100 = 4h used → 8 blocks from 2100: 2100, 2200 day; 2300, 0000–0400 night.
    const r = calculateChauffeurFare(ch({ pickupDate: '2026-10-07', pickupTime: '21:00', dropoffDate: '2026-10-08', dropoffTime: '01:00' }), rates, none);
    expect(r).toMatchObject({ ok: true, totalCents: 2 * 4500 + 6 * 5500 });
    expect(r.ok && r.lines[0].description.split('\n')).toEqual([
      'Weekday non-midnight: 2 hrs × S$45/hr = S$90', '7 Oct 2026 2100hrs – 2300hrs (2 hrs)', '',
      'Weekday midnight: 6 hrs × S$55/hr = S$330', '7 Oct 2026 2300hrs – 8 Oct 2026 0500hrs (6 hrs)',
    ]);
  });
  it('a padding block that starts at 0700 is a day hour', () => {
    // Wed 0300 → 0400 used 1h → 8 blocks 0300–1000: 0300–0600 night (4), 0700–1000 day (4).
    expect(calculateChauffeurFare(ch({ pickupDate: '2026-10-07', pickupTime: '03:00', dropoffDate: '2026-10-07', dropoffTime: '04:00' }), rates, none))
      .toMatchObject({ ok: true, totalCents: 4 * 5500 + 4 * 4500 });
  });
  it('charges the whole public holiday at the PH rate, minimum 8h', () => {
    // Deepavali in lieu Mon 2026-11-09, 1 hour used → 8 blocks, all PH.
    expect(calculateChauffeurFare(ch({ pickupDate: '2026-11-09', pickupTime: '10:00', dropoffDate: '2026-11-09', dropoffTime: '11:00' }), rates, new Set(['2026-11-09'])))
      .toMatchObject({ ok: true, totalCents: 8 * 8000 });
  });
  it('moves into the weekend rate at midnight Friday → Saturday', () => {
    // Fri 2026-10-09 2200 → Sat 0200 → 8 blocks: 2200 day, 2300 night, 0000–0500 weekend (6).
    expect(calculateChauffeurFare(ch({ pickupDate: '2026-10-09', pickupTime: '22:00', dropoffDate: '2026-10-10', dropoffTime: '02:00' }), rates, none))
      .toMatchObject({ ok: true, totalCents: 4500 + 5500 + 6 * 8000 });
  });
  it('bills beyond 8h by the minute once the job is longer', () => {
    // Wed 0900 → 1930 = 10h 30m, all day → 630 min × S$45/60.
    const r = calculateChauffeurFare(ch({ pickupDate: '2026-10-07', pickupTime: '09:00', dropoffDate: '2026-10-07', dropoffTime: '19:30' }), rates, none);
    expect(r).toMatchObject({ ok: true, totalCents: 47250 });
    expect(r.ok && r.lines[0].description.split('\n')[0]).toBe('Weekday non-midnight: 10 hrs 30 mins × S$45/hr = S$472.50');
  });
  it('rounds the time used up to the whole minute (18 min 42 s → 19 min)', () => {
    expect(chauffeurBilledMinutes('2026-10-07', '09:00:00', '2026-10-07', '17:18:42')).toBe(8 * 60 + 19);
    expect(chauffeurBilledMinutes('2026-10-07', '09:00', '2026-10-07', '17:19')).toBe(8 * 60 + 19);
    expect(chauffeurBilledMinutes('2026-10-07', '09:00', '2026-10-07', '10:00')).toBe(8 * 60);
    // 8h 19m at S$45/hr = S$374.25
    expect(calculateChauffeurFare(ch({ pickupDate: '2026-10-07', pickupTime: '09:00:00', dropoffDate: '2026-10-07', dropoffTime: '17:18:42' }), rates, none))
      .toMatchObject({ ok: true, totalCents: 37425 });
  });
  it('prices a Chauffeur-Only job as the vehicle Disposal base fare plus one Chauffeur line', () => {
    // E-Class 90/h, Wed 1000 → 1200 (2h → 3h vehicle minimum; 8h chauffeur minimum), 2 pickups.
    const r = calculateChauffeurJob(ch({ pickupDate: '2026-10-07', pickupTime: '10:00', dropoffDate: '2026-10-07', dropoffTime: '12:00', pickups: [place('A'), place('B')] }), eClass, rates, none);
    expect(r.ok && r.lines.map((l) => [l.chargeType, l.cents])).toEqual([['BASE_FARE', 3 * 9000], ['EXTRA_STOP', 2000], ['CHAUFFEUR', 8 * 4500]]);
  });
  it('adds "Entering Malaysia" below the bands, and into the Chauffeur amount, on a Malaysia Disposal', () => {
    // Sat 2026-10-10 0900 → 1700 (8h, weekend), Johor Bahru; Entering Malaysia S$100.
    const job = ch({ malaysiaDestination: 'JOHOR_BAHRU', pickupDate: '2026-10-10', pickupTime: '09:00', dropoffDate: '2026-10-10', dropoffTime: '17:00' });
    const r = calculateChauffeurFare(job, rates, none, { enteringMalaysiaCents: 10000 });
    expect(r.ok && r.lines).toEqual([{
      chargeType: 'CHAUFFEUR',
      cents: 8 * 8000 + 10000,
      description: 'Weekend / Public holiday: 8 hrs × S$80/hr = S$640\n10 Oct 2026 0900hrs – 1700hrs (8 hrs)\n\nEntering Malaysia: S$100',
    }]);
    expect(calculateChauffeurFare(job, rates, none, { enteringMalaysiaCents: null }))
      .toEqual({ ok: false, error: 'No "Chauffeur Entering Malaysia" charge in General rates → Additional charges.' });
  });
  it('prices a Chauffeur-Only Malaysia Disposal: Malaysia base fare + Chauffeur (with Entering Malaysia)', () => {
    const my: MalaysiaRates = { JOHOR_BAHRU: { minHours: '6', rate: '105.00' }, MALACCA: { minHours: '10', rate: '105.00' }, KUALA_LUMPUR: { minHours: '16', rate: '105.00' }, OTHERS: { minHours: '', rate: '105.00' } };
    const job = ch({ malaysiaDestination: 'JOHOR_BAHRU', pickupDate: '2026-10-07', pickupTime: '09:00', dropoffDate: '2026-10-07', dropoffTime: '13:00' });
    const r = calculateChauffeurJob(job, eClass, rates, none, { malaysiaRates: my, enteringMalaysiaCents: 10000 });
    // JB 4h → 6h × S$105; chauffeur 8h × S$45 + S$100.
    expect(r.ok && r.lines.map((l) => [l.chargeType, l.cents])).toEqual([['BASE_FARE', 6 * 10500], ['CHAUFFEUR', 8 * 4500 + 10000]]);
  });
  it('a non-Malaysia chauffeur job has no Entering Malaysia line', () => {
    const r = calculateChauffeurFare(ch({ pickupDate: '2026-10-07', pickupTime: '09:00', dropoffDate: '2026-10-07', dropoffTime: '17:00' }), rates, none, { enteringMalaysiaCents: 10000 });
    expect(r.ok && r.lines[0]).toMatchObject({ cents: 8 * 4500 });
    expect(r.ok && r.lines[0].description).not.toContain('Entering Malaysia');
  });
  it('leaves out the vehicle midnight surcharge on a Chauffeur-Only job', () => {
    const r = calculateChauffeurJob(ch({ pickupDate: '2026-10-07', pickupTime: '23:30', dropoffDate: '2026-10-08', dropoffTime: '02:00' }), eClass, rates, none);
    expect(r.ok && r.lines.some((l) => l.chargeType === 'MIDNIGHT_SURCHARGE')).toBe(false);
  });
  it('explains a missing chauffeur rate', () => {
    expect(calculateChauffeurFare(ch({ pickupDate: '2026-10-10', pickupTime: '10:00', dropoffDate: '2026-10-10', dropoffTime: '14:00' }), { ...rates, CHAUFFEUR_WEEKEND_PH: '' }, none))
      .toEqual({ ok: false, error: 'No "Weekends & Public Holidays" chauffeur rate set in General rates.' });
  });
});

describe('limousine rate matrix', () => {
  it('has the five base-charge columns plus Minimum Disposal Hours, all blank to start', () => {
    const v = emptyRateValues();
    expect(Object.keys(v)).toEqual(['transferAirportRate', 'transferRate', 'disposalHourlyRate', 'minDisposalHours', 'midnightSurcharge', 'extraStopRate']);
    expect(Object.keys(v)).toEqual(RATE_FIELDS.map((f) => f.key));
    expect(isBlankRate(v)).toBe(true);
    expect(isBlankRate({ ...v, transferRate: '90' })).toBe(false);
    expect(isBlankRate({ ...v, minDisposalHours: '3' })).toBe(false);
  });
  it('accepts blank or SGD with up to 2 decimals', () => {
    for (const ok of ['', '180', '12.50', ' 90 ']) expect(isRateValueValid(ok)).toBe(true);
    for (const bad of ['1.234', '-5', 'abc']) expect(isRateValueValid(bad)).toBe(false);
  });
  it('takes Minimum Disposal Hours as whole hours only', () => {
    const hours = RATE_FIELDS.find((f) => f.key === 'minDisposalHours')!;
    const money = RATE_FIELDS.find((f) => f.key === 'disposalHourlyRate')!;
    for (const ok of ['', '1', '3', ' 4 ', '999']) expect(isRateFieldValueValid(hours, ok)).toBe(true);
    for (const bad of ['0', '3.5', '1000', '-2', 'abc', '03']) expect(isRateFieldValueValid(hours, bad)).toBe(false);
    expect(isRateFieldValueValid(money, '12.50')).toBe(true);
    expect(cleanRateFieldInput(hours, '3.5h')).toBe('35');
    expect(cleanRateFieldInput(money, 'S$3.50')).toBe('3.50');
  });
  it('keys rows by vehicle type name, case- and space-insensitively', () => {
    expect(rateKeyOf('  V-Class ')).toBe(rateKeyOf('v-class'));
    expect(rateKeyOf('14-ft  Lorry')).toBe(rateKeyOf('14-ft lorry'));
  });
});
