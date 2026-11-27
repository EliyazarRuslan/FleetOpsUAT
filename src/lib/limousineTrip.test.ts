import { describe, expect, it } from 'vitest';
import {
  composeBookingNotes, formatAirportDetail, formatGuestLines, formatJobTypeLines, isAirportDetailReady, formatPickupTimeLine, formatStopLines, formatTripLine,
  formatServiceTypeLine, guestOf, jobTypeSummaryOf, pickupTimeOf, sameOptionName, serviceTypeOf, tripLinesOf,
  formatHrs, formatJobCard, formatJobCodeLine, hhmmToTime, jobCodeDatePrefix, jobCodeOf, nextJobCode, limousineJobIdDatePrefix, nextLimousineJobId, parseLimousineNotes, limousineJobStatus, pickupInstant, isAutoCompleteDue,
  dropoffTimeOf, formatDropoffTimeLine, formatTimeRange, formatChauffeurOnlyLine, minutesBetween, formatMalaysiaLine, isMalaysiaVehicleType, formatAdditionalItemLines, isLargeCoach, PEAK_EVENT_LINE, LIMOUSINE_CODE_PREFIX, JOB_CODE_RE, transferDropoffDate, effectiveDropoffTime,
} from './limousineTrip';

describe('dropoff time (Disposal)', () => {
  it('reads back from the header and formats as a range, flagging next-day dropoffs', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('DISPOSAL'), formatPickupTimeLine('12:34'), formatDropoffTimeLine('18:00'), ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }])], undefined);
    expect(dropoffTimeOf(notes)).toBe('18:00');
    expect(parseLimousineNotes(notes).dropoffTime).toBe('18:00');
    expect(tripLinesOf(notes)).toEqual(['Pickup: Non-airport — A']);
    expect(formatTimeRange('12:34', '18:00')).toBe('1234hrs – 1800hrs');
    expect(formatTimeRange('22:00', '02:00')).toBe('2200hrs – 0200hrs (+1 day)');
    expect(formatTimeRange('12:34', null)).toBe('1234hrs');
  });
  it('shows a multi-day Disposal as a date range on the card and in the time range', () => {
    const card = formatJobCard({ vehicleType: 'V-Class', serviceType: 'DISPOSAL', pickupDate: '2026-09-26', pickupTime: '22:00', dropoffDate: '2026-09-27', dropoffTime: '02:00',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }], jobCode: '26092601' }).split('\n');
    expect(card.slice(1, 3)).toEqual(['Date: 26 Sep 2026 – 27 Sep 2026', 'Time: 2200hrs – 0200hrs']);
    expect(formatTimeRange('22:00', '02:00', { pickupDate: '2026-09-26', dropoffDate: '2026-09-27' })).toBe('2200hrs – 27 Sep 2026 0200hrs');
    expect(formatTimeRange('09:00', '13:00', { pickupDate: '2026-10-19', dropoffDate: '2026-10-20', withStartDate: true })).toBe('19 Oct 2026 0900hrs – 20 Oct 2026 1300hrs');
    // Same day: no dates either way.
    expect(formatTimeRange('09:00', '18:00', { pickupDate: '2026-10-19', dropoffDate: '2026-10-19', withStartDate: true })).toBe('0900hrs – 1800hrs');
    expect(minutesBetween('2026-09-26', '22:00', '2026-09-27', '02:00')).toBe(240);
    expect(minutesBetween('2026-09-26', '12:00', '2026-09-26', '11:00')).toBeLessThan(0);
  });
  it('puts the range on a job card when it has a dropoff time', () => {
    const base = { vehicleType: 'V-class', pickupDate: '2026-09-26', pickupTime: '12:34', dropoffTime: '18:00', pickups: [{ locationType: 'NON_AIRPORT' as const, detail: 'A' }], dropoffs: [{ locationType: 'NON_AIRPORT' as const, detail: 'B' }], jobCode: '26092601' };
    expect(formatJobCard({ ...base, serviceType: 'DISPOSAL' }).split('\n')[2]).toBe('Time: 1234hrs – 1800hrs');
    expect(formatJobCard({ ...base, serviceType: 'TRANSFER' }).split('\n')[2]).toBe('Time: 1234hrs – 1800hrs');
    expect(formatJobCard({ ...base, serviceType: 'TRANSFER', dropoffTime: null }).split('\n')[2]).toBe('Time: 1234hrs');
  });
});

describe('Transfer dropoff time', () => {
  it('stores the optional dropoff time and derives a next-day date for an overnight transfer', () => {
    const notes = composeBookingNotes([
      formatServiceTypeLine('TRANSFER'),
      formatPickupTimeLine('22:00'),
      formatDropoffTimeLine('02:00'),
      ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }]),
    ], undefined);
    expect(parseLimousineNotes(notes)).toMatchObject({ serviceType: 'TRANSFER', pickupTime: '22:00', dropoffTime: '02:00' });
    expect(transferDropoffDate('2026-10-14', '22:00', '02:00')).toBe('2026-10-15');
    expect(transferDropoffDate('2026-10-14', '09:00', '12:00')).toBe('2026-10-14');
    expect(transferDropoffDate('2026-10-14', '09:00', '09:00')).toBe('2026-10-15');
    expect(formatTimeRange('22:00', '02:00', { pickupDate: '2026-10-14', dropoffDate: '2026-10-15' })).toBe('2200hrs – 15 Oct 2026 0200hrs');
  });
  it('takes a Transfer with no DO time as 1 hour; an entered DO time wins', () => {
    expect(effectiveDropoffTime('TRANSFER', '09:15', null)).toBe('10:15');
    expect(effectiveDropoffTime('TRANSFER', '23:30', '')).toBe('00:30');
    expect(effectiveDropoffTime('TRANSFER', '09:15', '09:40')).toBe('09:40');
    expect(effectiveDropoffTime('DISPOSAL', '09:15', null)).toBeNull();
    expect(effectiveDropoffTime('TRANSFER', null, null)).toBeNull();
  });
});

describe('Peak Event Period', () => {
  it('rides in the header, reads back, and is named on the job card', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('TRANSFER'), PEAK_EVENT_LINE, ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }])], 'F1 weekend');
    expect(parseLimousineNotes(notes)).toMatchObject({ peakEvent: true, notes: 'F1 weekend' });
    expect(parseLimousineNotes('Service type: Transfer').peakEvent).toBe(false);
    const card = formatJobCard({ vehicleType: 'S-Class', serviceType: 'TRANSFER', pickupDate: '2026-10-04', pickupTime: '20:00', pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }],
      dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }], peakEvent: true, jobCode: '04102601' });
    expect(card.split('\n')[0]).toBe('S-Class Transfer · Peak Event');
  });
});

describe('Additional items', () => {
  it('ride in the header only when set, read back, and list on the job card below Guest', () => {
    expect(formatAdditionalItemLines({ boosterSeats: 0, babySeats: 0, outsideCity: false })).toEqual([]);
    const lines = formatAdditionalItemLines({ boosterSeats: 2, babySeats: 1, outsideCity: true });
    expect(lines).toEqual(['Booster seats: 2', 'Baby seats: 1', 'Outside city area: Yes']);
    const notes = composeBookingNotes([formatServiceTypeLine('TRANSFER'), ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }]), ...formatGuestLines('Jane', undefined), ...lines], 'VIP');
    expect(parseLimousineNotes(notes)).toMatchObject({ items: { boosterSeats: 2, babySeats: 1, outsideCity: true }, notes: 'VIP' });
    const card = formatJobCard({ vehicleType: 'V-Class', serviceType: 'TRANSFER', pickupDate: '2026-10-20', pickupTime: '08:00', pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }],
      dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }], guestName: 'Jane', items: { boosterSeats: 2, babySeats: 1, outsideCity: true }, jobCode: '20102601' }).split('\n');
    expect(card.slice(card.indexOf('Guest: Jane'), card.indexOf('Guest: Jane') + 2)).toEqual(['Guest: Jane', 'Items: 2 booster seats, 1 baby seat, outside city area']);
  });
  it('knows the large coaches for the outside-city rate', () => {
    expect(isLargeCoach('23-Seater')).toBe(true);
    expect(isLargeCoach(' 44-seater ')).toBe(true);
    expect(isLargeCoach('13-Seater')).toBe(false);
  });
});

describe('Malaysia Disposal', () => {
  it('rides in the header, reads back, and names the destination on the job card', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('DISPOSAL'), formatMalaysiaLine('KUALA_LUMPUR'), ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }])], 'VIP');
    expect(parseLimousineNotes(notes)).toMatchObject({ malaysiaDestination: 'KUALA_LUMPUR', notes: 'VIP' });
    expect(parseLimousineNotes('Service type: Disposal').malaysiaDestination).toBeNull();
    const card = formatJobCard({ vehicleType: 'V-Class', serviceType: 'DISPOSAL', pickupDate: '2026-10-20', pickupTime: '08:00', dropoffDate: '2026-10-20', dropoffTime: '20:00',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }], malaysiaDestination: 'KUALA_LUMPUR', jobCode: '20102601' });
    expect(card.split('\n')[0]).toBe('V-Class Disposal (Malaysia — Kuala Lumpur)');
  });
  it('allows only V-Class and 13-Seater, case- and space-insensitively', () => {
    for (const ok of ['V-Class', 'v-class', ' 13-Seater ']) expect(isMalaysiaVehicleType(ok)).toBe(true);
    for (const bad of ['S-Class', 'Saloon', '13 Seater']) expect(isMalaysiaVehicleType(bad)).toBe(false);
  });
});

describe('Chauffeur-Only Service (withdrawn — old jobs still read)', () => {
  it('an old job’s Chauffeur-only line still parses, but no longer shows in the summary', () => {
    const notes = composeBookingNotes([
      formatServiceTypeLine('DISPOSAL'), ...formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }]),
      ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'V-Class' }), formatChauffeurOnlyLine(true),
    ], 'VIP');
    const p = parseLimousineNotes(notes);
    expect(p.chauffeurOnly).toBe(true);
    expect(p.notes).toBe('VIP');
    expect(jobTypeSummaryOf(notes)).toBe('Outsource · Source: ABC · Vehicle type: V-Class');
    expect(parseLimousineNotes(composeBookingNotes([formatChauffeurOnlyLine(false)], undefined)).chauffeurOnly).toBe(false);
    expect(parseLimousineNotes('Service type: Transfer').chauffeurOnly).toBeNull();
  });
});

describe('limousineJobStatus', () => {
  const trip = formatStopLines('PICKUP', [{ locationType: 'NON_AIRPORT', detail: 'A' }]);
  it('is Unassigned with no or a partial job type, Assigned once every field is filled', () => {
    expect(limousineJobStatus('PENDING', composeBookingNotes(trip, undefined))).toBe('UNASSIGNED');
    expect(limousineJobStatus('PENDING', composeBookingNotes([...trip, ...formatJobTypeLines('IN_HOUSE', { driverName: 'Ali', vehicleType: 'Sedan' })], undefined))).toBe('UNASSIGNED');
    expect(limousineJobStatus('PENDING', composeBookingNotes([...trip, ...formatJobTypeLines('IN_HOUSE', { driverName: 'Ali', vehicleName: 'SBA1', vehicleType: 'Sedan' })], undefined))).toBe('ASSIGNED');
    expect(limousineJobStatus('PENDING', composeBookingNotes([...trip, ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'Sedan' })], undefined))).toBe('ASSIGNED');
  });
  it('is Completed from the booking status regardless of job type', () => {
    expect(limousineJobStatus('COMPLETED', null)).toBe('COMPLETED');
  });
  it('auto-completes an Assigned job exactly 24h after its pickup (Singapore time)', () => {
    const notes = composeBookingNotes([formatPickupTimeLine('14:05'), ...trip, ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'Sedan' })], undefined);
    // Pickup 30 Sep 14:05 SGT = 06:05Z; due 1 Oct 06:05Z.
    expect(pickupInstant('2026-09-30', '14:05')?.toISOString()).toBe('2026-09-30T06:05:00.000Z');
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T06:04:59Z'))).toBe('ASSIGNED');
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T06:05:00Z'))).toBe('COMPLETED');
    expect(isAutoCompleteDue(notes, '2026-09-30', new Date('2026-10-01T06:05:00Z'))).toBe(true);
  });
  it('auto-completes a Transfer with no DO time 24h after pickup + 1 hour', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('14:05'), ...trip, ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'Sedan' })], undefined);
    // Pickup 30 Sep 14:05 SGT = 06:05Z; taken to end 07:05Z; due 1 Oct 07:05Z.
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T07:04:59Z'), null)).toBe('ASSIGNED');
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T07:05:00Z'), null)).toBe('COMPLETED');
  });
  it('auto-completes a Transfer 24h after its recorded dropoff', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('22:00'), formatDropoffTimeLine('02:00'), ...trip, ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'Sedan' })], undefined);
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T17:59:59Z'), '2026-10-01')).toBe('ASSIGNED');
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T18:00:00Z'), '2026-10-01')).toBe('COMPLETED');
  });
  it('auto-completes a Disposal 24h after its dropoff (on the dropoff date)', () => {
    const notes = composeBookingNotes([formatServiceTypeLine('DISPOSAL'), formatPickupTimeLine('09:00'), formatDropoffTimeLine('18:00'), ...trip, ...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC', vehicleType: 'Sedan' })], undefined);
    // Dropoff 2 Oct 1800 SGT = 1000Z; due 3 Oct 1000Z — not 24h after the 30 Sep pickup.
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-01T01:00:00Z'), '2026-10-02')).toBe('ASSIGNED');
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-03T09:59:59Z'), '2026-10-02')).toBe('ASSIGNED');
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2026-10-03T10:00:00Z'), '2026-10-02')).toBe('COMPLETED');
    expect(isAutoCompleteDue(notes, '2026-09-30', new Date('2026-10-03T10:00:00Z'), '2026-10-02')).toBe(true);
  });
  it('never auto-completes an Unassigned job', () => {
    const notes = composeBookingNotes([formatPickupTimeLine('14:05'), ...trip], undefined);
    expect(limousineJobStatus('PENDING', notes, '2026-09-30', new Date('2027-01-01T00:00:00Z'))).toBe('UNASSIGNED');
    expect(isAutoCompleteDue(notes, '2026-09-30', new Date('2027-01-01T00:00:00Z'))).toBe(false);
  });
});

describe('parseLimousineNotes', () => {
  it('reads every stored header line back into its field (Edit job prefill)', () => {
    const notes = composeBookingNotes([
      formatJobCodeLine('30092601'), formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('14:05'),
      ...formatStopLines('PICKUP', [{ locationType: 'AIRPORT', detail: 'SIN · T3 · SQ321' }]),
      ...formatStopLines('DROPOFF', [{ locationType: 'NON_AIRPORT', detail: 'A' }, { locationType: 'NON_AIRPORT', detail: 'B' }]),
      ...formatGuestLines('Jane Tan', '+6591234567'),
      ...formatJobTypeLines('IN_HOUSE', { driverName: 'Ali', vehicleName: 'SBA1234A', vehicleType: 'Alphard' }),
    ], 'VIP guest\nsecond line');
    expect(parseLimousineNotes(notes)).toEqual({
      jobCode: '30092601', serviceType: 'TRANSFER', pickupTime: '14:05', dropoffTime: null,
      pickups: [{ locationType: 'AIRPORT', detail: 'SIN · T3 · SQ321' }],
      dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'A' }, { locationType: 'NON_AIRPORT', detail: 'B' }],
      guestName: 'Jane Tan', guestPhone: '+6591234567',
      jobType: 'IN_HOUSE', driverName: 'Ali', vehicleName: 'SBA1234A', sourceName: '', vehicleType: 'Alphard', startMileage: null, endMileage: null, chauffeurOnly: null, malaysiaDestination: null, items: { boosterSeats: 0, babySeats: 0, outsideCity: false }, peakEvent: false,
      notes: 'VIP guest\nsecond line',
    });
  });
  it('reads an outsource job with no guest or notes', () => {
    const p = parseLimousineNotes(composeBookingNotes([...formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC Limo', vehicleType: 'Sedan' })], undefined));
    expect(p).toMatchObject({ jobType: 'OUTSOURCE', sourceName: 'ABC Limo', vehicleType: 'Sedan', guestName: '', notes: '', jobCode: null });
  });
});

describe('pickup time 0000hrs', () => {
  it('converts HHMM to HH:MM and rejects out-of-range times', () => {
    expect(hhmmToTime('0000')).toBe('00:00');
    expect(hhmmToTime('1405')).toBe('14:05');
    expect(hhmmToTime('2400')).toBeNull();
    expect(hhmmToTime('1260')).toBeNull();
    expect(hhmmToTime('930')).toBeNull();
  });
  it('formats as 0000hrs', () => {
    expect(formatHrs('09:30')).toBe('0930hrs');
  });
});

describe('job card', () => {
  it('prefixes the code with the Singapore date (DDMMYY)', () => {
    // 17:30 UTC on 30 Sep is already 1 Oct in Singapore.
    expect(jobCodeDatePrefix(new Date('2026-09-30T10:00:00Z'))).toBe('300926');
    expect(jobCodeDatePrefix(new Date('2026-09-30T17:30:00Z'))).toBe('011026');
  });
  it('runs the day number from the highest issued code', () => {
    expect(nextJobCode('300926', [])).toBe('30092601');
    expect(nextJobCode('300926', ['30092601', '30092603', '29092609'])).toBe('30092604');
    expect(nextJobCode('300926', ['30092699'])).toBe('300926100');
  });
  it('creates six-character radix-32 IDs from Singapore YYMMDD and the daily sequence', () => {
    expect(limousineJobIdDatePrefix(new Date('2026-09-30T10:00:00Z'))).toBe('260930');
    expect(limousineJobIdDatePrefix(new Date('2026-09-30T17:30:00Z'))).toBe('261001');
    expect(nextLimousineJobId('261106', [])).toBe('7P0AAH');
    expect(nextLimousineJobId('261106', ['7P0AAH', '7P0AAJ', 'L06112601'])).toBe('7P0AAK');
    expect(nextLimousineJobId('000101', [])).toBe('0032K9');
    expect(() => nextLimousineJobId('991231', ['TH9VVV'])).toThrow('Daily limousine job ID limit reached (999)');
    expect(JOB_CODE_RE.test('7P0AAH')).toBe(true);
    expect(JOB_CODE_RE.test('L06112601')).toBe(true);
    expect(JOB_CODE_RE.test('C06112601')).toBe(false);
    expect(jobCodeOf(formatJobCodeLine('7P0AAH'))).toBe('7P0AAH');
  });
  it('Limousine codes start with L (Chauffeur with C); codes saved before the L still read', () => {
    const prefix = `${LIMOUSINE_CODE_PREFIX}${jobCodeDatePrefix(new Date('2026-10-05T04:00:00Z'))}`;
    expect(prefix).toBe('L051026');
    expect(nextJobCode(prefix, ['L05102601', 'L05102602'])).toBe('L05102603');
    expect(jobCodeOf(composeBookingNotes([formatJobCodeLine('L05102601'), formatServiceTypeLine('TRANSFER')], undefined))).toBe('L05102601');
    expect(jobCodeOf(composeBookingNotes([formatJobCodeLine('02102601'), formatServiceTypeLine('TRANSFER')], undefined))).toBe('02102601');
    expect(JOB_CODE_RE.test('L05102601')).toBe(true);
    expect(JOB_CODE_RE.test('C05102601')).toBe(false);
  });
  it('stores the code in the notes header and reads it back', () => {
    const notes = composeBookingNotes([formatJobCodeLine('30092601'), formatServiceTypeLine('TRANSFER'), formatPickupTimeLine('14:05')], 'VIP');
    expect(jobCodeOf(notes)).toBe('30092601');
    expect(serviceTypeOf(notes)).toBe('Transfer');
    expect(pickupTimeOf(notes)).toBe('14:05');
    expect(jobCodeOf('Service type: Disposal')).toBeNull();
  });
  it('renders the card template', () => {
    const card = formatJobCard({
      vehicleType: 'Alphard', serviceType: 'TRANSFER', pickupDate: '2026-09-30', pickupTime: '14:05',
      pickups: [{ locationType: 'AIRPORT', detail: 'SIN · T3 · SQ321' }],
      dropoffs: [{ locationType: 'NON_AIRPORT', detail: '10 Bayfront Ave' }],
      guestName: 'Jane Tan', guestPhone: '+6591234567', jobCode: '30092601',
    });
    expect(card).toBe(['Alphard Transfer', 'Date: 30 Sep 2026', 'Time: 1405hrs', '', 'PU: SIN T3 SQ321', 'DO: 10 Bayfront Ave', 'Guest: Jane Tan +6591234567', '', '#30092601'].join('\n'));
  });
  it('prints job notes below the Guest line, keeping extra lines', () => {
    const card = formatJobCard({
      vehicleType: 'V-Class', serviceType: 'TRANSFER', pickupDate: '2026-09-30', pickupTime: '14:05',
      pickups: [{ locationType: 'AIRPORT', detail: 'SIN · T3 · SQ321' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'MBS' }],
      guestName: 'Jane Tan', guestPhone: '+6591234567', notes: ' Meet at Door 5 \n\nBaby seat needed ', jobCode: '30092601',
    });
    expect(card.split('\n').slice(-6)).toEqual(['Guest: Jane Tan +6591234567', 'Notes:', 'Meet at Door 5', 'Baby seat needed', '', '#30092601']);
    const noNotes = formatJobCard({
      vehicleType: 'V-Class', serviceType: 'TRANSFER', pickupDate: '2026-09-30', pickupTime: '14:05',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }], dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }], notes: '  ', jobCode: '30092601',
    });
    expect(noNotes).not.toContain('Notes:');
  });
  it('numbers multiple stops and drops an empty guest line', () => {
    const card = formatJobCard({
      vehicleType: 'Sedan', serviceType: 'TRANSFER', pickupDate: '2026-01-05', pickupTime: '00:00',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }, { locationType: 'NON_AIRPORT', detail: 'B' }],
      dropoffs: [{ locationType: 'AIRPORT', detail: 'SIN · T1 · TR12A' }], jobCode: '05012601',
    });
    expect(card.split('\n')).toEqual(['Sedan Transfer', 'Date: 5 Jan 2026', 'Time: 0000hrs', '', 'PU1: A', 'PU2: B', 'DO: SIN T1 TR12A', '', '#05012601']);
  });
  it('has no DO line on a Disposal (no dropoff location), even for an old job that stored one', () => {
    const card = formatJobCard({
      vehicleType: 'Sedan', serviceType: 'DISPOSAL', pickupDate: '2026-01-05', pickupTime: '09:00', dropoffDate: '2026-01-05', dropoffTime: '18:00',
      pickups: [{ locationType: 'NON_AIRPORT', detail: 'A' }],
      dropoffs: [{ locationType: 'NON_AIRPORT', detail: 'B' }], jobCode: 'L05012601',
    });
    expect(card).not.toContain('DO');
    expect(card.split('\n')).toEqual(['Sedan Disposal', 'Date: 5 Jan 2026', 'Time: 0900hrs – 1800hrs', '', 'PU: A', '', '#L05012601']);
  });
});

describe('service type', () => {
  it('leads the header and reads back without disturbing the other lines', () => {
    expect(formatServiceTypeLine('TRANSFER')).toBe('Service type: Transfer');
    const notes = composeBookingNotes([formatServiceTypeLine('DISPOSAL'), formatPickupTimeLine('09:30'), 'Pickup: Airport — T3'], 'VIP');
    expect(serviceTypeOf(notes)).toBe('Disposal');
    expect(pickupTimeOf(notes)).toBe('09:30');
    expect(tripLinesOf(notes)).toEqual(['Pickup: Airport — T3']);
  });

  it('is null for bookings made without it', () => {
    expect(serviceTypeOf('Pickup time: 09:30\nVIP')).toBeNull();
    expect(serviceTypeOf(null)).toBeNull();
  });
});

describe('job type', () => {
  it('in house carries driver + vehicle and reads back as a summary', () => {
    const lines = formatJobTypeLines('IN_HOUSE', { driverName: ' Ali ', vehicleName: 'SBA1234A', sourceName: 'ignored' });
    expect(lines).toEqual(['Job type: In house', 'Driver: Ali', 'Vehicle: SBA1234A']);
    const notes = composeBookingNotes(['Pickup: Airport — T3', ...lines], 'VIP');
    expect(jobTypeSummaryOf(notes)).toBe('In house · Driver: Ali · Vehicle: SBA1234A');
    expect(tripLinesOf(notes)).toEqual(['Pickup: Airport — T3']);
  });

  it('outsource carries only the source', () => {
    expect(formatJobTypeLines('OUTSOURCE', { driverName: 'x', sourceName: 'ABC Limo' })).toEqual(['Job type: Outsource', 'Source: ABC Limo']);
  });

  it('both job types carry the vehicle type last', () => {
    expect(formatJobTypeLines('OUTSOURCE', { sourceName: 'ABC Limo', vehicleType: ' Alphard ' })).toEqual([
      'Job type: Outsource', 'Source: ABC Limo', 'Vehicle type: Alphard',
    ]);
    const lines = formatJobTypeLines('IN_HOUSE', { driverName: 'Ali', vehicleName: 'SBA1234A', vehicleType: '13 Seaters' });
    expect(jobTypeSummaryOf(composeBookingNotes(lines, 'VIP'))).toBe(
      'In house · Driver: Ali · Vehicle: SBA1234A · Vehicle type: 13 Seaters',
    );
  });

  it('is null for bookings without a job type', () => {
    expect(jobTypeSummaryOf('Pickup: Airport — T3')).toBeNull();
    expect(jobTypeSummaryOf(null)).toBeNull();
  });
});

describe('sameOptionName', () => {
  it('ignores case and extra whitespace', () => {
    expect(sameOptionName(' sba  1234a', 'SBA 1234A')).toBe(true);
    expect(sameOptionName('SBA1234A', 'SBA1234B')).toBe(false);
  });
});

describe('guest details', () => {
  it('round-trips name and phone through the notes header', () => {
    const notes = composeBookingNotes(
      [formatPickupTimeLine('14:05'), 'Pickup: Airport — T3', ...formatGuestLines(' Jane Tan ', '+6591234567')],
      'VIP',
    );
    expect(notes).toBe('Pickup time: 14:05\nPickup: Airport — T3\nGuest name: Jane Tan\nGuest phone: +6591234567\nVIP');
    expect(guestOf(notes)).toEqual({ name: 'Jane Tan', phone: '+6591234567' });
    expect(tripLinesOf(notes)).toEqual(['Pickup: Airport — T3']);
    expect(pickupTimeOf(notes)).toBe('14:05');
  });

  it('omits blank guest fields', () => {
    expect(formatGuestLines('  ', undefined)).toEqual([]);
    expect(formatGuestLines('Jane', '')).toEqual(['Guest name: Jane']);
    expect(guestOf('Pickup: Airport — T3')).toEqual({ name: null, phone: null });
  });
});

describe('pickup time', () => {
  it('round-trips through the notes header', () => {
    const notes = composeBookingNotes([formatPickupTimeLine('14:05'), 'Pickup: Airport — T3'], 'VIP');
    expect(notes).toBe('Pickup time: 14:05\nPickup: Airport — T3\nVIP');
    expect(pickupTimeOf(notes)).toBe('14:05');
  });

  it('is null when absent or only in free text', () => {
    expect(pickupTimeOf('Pickup: Airport — T3')).toBeNull();
    expect(pickupTimeOf('note\nPickup time: 14:05')).toBeNull();
    expect(pickupTimeOf(null)).toBeNull();
  });
});

describe('formatTripLine', () => {
  it('reads as "<leg>: <location type> — <detail>"', () => {
    expect(formatTripLine('PICKUP', 'AIRPORT', '  T3 · SQ321 ')).toBe('Pickup: Airport — T3 · SQ321');
    expect(formatTripLine('DROPOFF', 'NON_AIRPORT', '10 Bayfront Ave')).toBe('Dropoff: Non-airport — 10 Bayfront Ave');
  });
});

describe('airport detail', () => {
  it('formats code · terminal · flight, normalised', () => {
    expect(formatAirportDetail({ airportCode: ' sin', terminal: 't3 ', flightNo: 'sq 321' })).toBe('SIN · T3 · SQ321');
    expect(formatTripLine('PICKUP', 'AIRPORT', formatAirportDetail({ airportCode: 'SIN', terminal: 'T1', flightNo: '3K512' })))
      .toBe('Pickup: Airport — SIN · T1 · 3K512');
  });

  it('requires a 3-letter code, a short terminal and an IATA flight number', () => {
    expect(isAirportDetailReady({ airportCode: 'SIN', terminal: 'T3', flightNo: 'SQ321' })).toBe(true);
    expect(isAirportDetailReady({ airportCode: 'sin', terminal: 'JT', flightNo: 'tr 12a' })).toBe(true);
    expect(isAirportDetailReady({ airportCode: 'SINGAPORE', terminal: 'T3', flightNo: 'SQ321' })).toBe(false);
    expect(isAirportDetailReady({ airportCode: 'SIN', terminal: '', flightNo: 'SQ321' })).toBe(false);
    expect(isAirportDetailReady({ airportCode: 'SIN', terminal: 'T3', flightNo: 'SQ' })).toBe(false);
    expect(isAirportDetailReady({ airportCode: 'SIN', terminal: 'T 3 east', flightNo: 'SQ321' })).toBe(false);
  });
});

describe('formatStopLines', () => {
  it('leaves a single stop unnumbered', () => {
    expect(formatStopLines('PICKUP', [{ locationType: 'AIRPORT', detail: 'T3' }])).toEqual(['Pickup: Airport — T3']);
  });

  it('numbers multiple stops and they parse back as trip lines', () => {
    const lines = formatStopLines('DROPOFF', [
      { locationType: 'NON_AIRPORT', detail: 'MBS lobby' },
      { locationType: 'AIRPORT', detail: 'T1' },
    ]);
    expect(lines).toEqual(['Dropoff 1: Non-airport — MBS lobby', 'Dropoff 2: Airport — T1']);
    expect(tripLinesOf(composeBookingNotes(lines, 'VIP'))).toEqual(lines);
  });
});

describe('composeBookingNotes', () => {
  const legs = ['Pickup: Airport — T1', 'Dropoff: Non-airport — MBS lobby'];

  it('puts pickup then dropoff first and keeps free-text notes after them', () => {
    expect(composeBookingNotes(legs, '  VIP, meet at gate ')).toBe(
      'Pickup: Airport — T1\nDropoff: Non-airport — MBS lobby\nVIP, meet at gate',
    );
  });

  it('is just the trip lines when there are no notes', () => {
    expect(composeBookingNotes(legs, '   ')).toBe('Pickup: Airport — T1\nDropoff: Non-airport — MBS lobby');
    expect(composeBookingNotes(legs, undefined)).toBe('Pickup: Airport — T1\nDropoff: Non-airport — MBS lobby');
  });
});

describe('tripLinesOf', () => {
  it('extracts both leading trip lines and stops at the free-text notes', () => {
    expect(tripLinesOf('Pickup: Airport — T3\nDropoff: Non-airport — 10 Bayfront Ave\nCall on arrival')).toEqual([
      'Pickup: Airport — T3',
      'Dropoff: Non-airport — 10 Bayfront Ave',
    ]);
  });

  it('skips the pickup time line in the header', () => {
    expect(tripLinesOf('Pickup time: 14:05\nPickup: Airport — T3\nDropoff: Non-airport — MBS\nVIP')).toEqual([
      'Pickup: Airport — T3',
      'Dropoff: Non-airport — MBS',
    ]);
  });

  it('is empty for legacy notes without trip lines', () => {
    expect(tripLinesOf('Pickup at hotel lobby')).toEqual([]);
    expect(tripLinesOf(null)).toEqual([]);
    expect(tripLinesOf('')).toEqual([]);
  });
});
