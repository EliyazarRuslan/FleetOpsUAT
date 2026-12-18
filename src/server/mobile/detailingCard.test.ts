import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

const probe = vi.hoisted(() => ({ schema: vi.fn(), pool: vi.fn() }));
vi.mock('@/lib/db', () => ({ sql: {}, getReadPool: probe.pool }));
vi.mock('@/server/agreementSigning/schema', () => ({ hasAgreementSigningSchema: probe.schema }));

import { AGREEMENT_TO_SIGN_COLUMN, SIGNING_PROBE_RETRY_MS, resetSigningCardProbe, mobileDetailingColumns, mapDetailingRow, VEHICLE_FLEET_JOIN, DETAILING_COLUMNS, parseSeqList, attachEffectiveReports, type EffectiveReportRow } from './detailingCard';

const baseRow = {
  id: 'j1', vehicle_number: 'SNN8731G', replacement_vehicle: 'SMC3685J',
  veh_obu_number: '123', veh_fuel_type: 'Petrol', job_date: '2026-09-28', workshop_scopes: null,
};

describe('detailingCard replacement fuel type', () => {
  it('normalises the replacement fleet fuel type like the primary one', () => {
    const card = mapDetailingRow({ ...baseRow, rpl_fuel_type: 'Diesel Hybrid' }, null, null);
    expect(card.fuelType).toBe('PETROL');
    expect(card.replacementFuelType).toBe('DIESEL_HYBRID');
  });
  it('is null when the replacement has no fleet row', () => {
    expect(mapDetailingRow({ ...baseRow, rpl_fuel_type: null }, null, null).replacementFuelType).toBeNull();
  });
  it('joins the fleet master for the replacement plate and selects its fuel type', () => {
    expect(VEHICLE_FLEET_JOIN).toContain('flr ON flr.vehicle_no = j.replacement_vehicle');
    expect(DETAILING_COLUMNS).toContain('flr.fuel_type AS rpl_fuel_type');
  });
});

describe('detailingCard service mileage', () => {
  it('parses the fleet-master service mileage text and the job reading', () => {
    const card = mapDetailingRow({
      ...baseRow,
      veh_last_svc_km: '79,858', veh_last_svc_date: ' 2026-03-05 ', veh_next_svc_km: '89858',
      current_mileage: 81204,
    }, null, null);
    expect(card.lastServicingMileage).toBe(79858);
    expect(card.lastServicingDate).toBe('2026-03-05');
    expect(card.nextServicingMileage).toBe(89858);
    expect(card.currentMileage).toBe(81204);
  });
  it('is null when the fleet row is missing or holds a placeholder', () => {
    const card = mapDetailingRow({ ...baseRow, veh_last_svc_km: '#N/A', veh_last_svc_date: '' }, null, null);
    expect(card.lastServicingMileage).toBeNull();
    expect(card.lastServicingDate).toBeNull();
    expect(card.nextServicingMileage).toBeNull();
    expect(card.currentMileage).toBeNull();
  });
  it('selects the primary vehicle service columns and the job reading', () => {
    expect(DETAILING_COLUMNS).toContain('flv.last_servicing_mileage AS veh_last_svc_km');
    expect(DETAILING_COLUMNS).toContain('flv.next_servicing_mileage AS veh_next_svc_km');
    expect(DETAILING_COLUMNS).toContain('flv.last_servicing_date AS veh_last_svc_date');
    expect(DETAILING_COLUMNS).toContain('j.current_mileage');
  });
});

describe('detailingCard replacement dashboard checks', () => {
  it('maps the replacement service record and its filed checks', () => {
    const card = mapDetailingRow({
      ...baseRow, rpl_last_svc_km: '4,000', rpl_last_svc_date: '2026-06-01', rpl_next_svc_km: '14000',
      rpl_handover_km: 5012, rpl_return_done: 1,
    }, null, null);
    expect(card).toMatchObject({
      replacementLastServicingMileage: 4000, replacementLastServicingDate: '2026-06-01',
      replacementNextServicingMileage: 14000, replacementHandoverKm: 5012, replacementReturnDone: true,
    });
  });
  it('reads not-yet-handed-over when no checks exist', () => {
    const card = mapDetailingRow({ ...baseRow, rpl_handover_km: null, rpl_return_done: 0 }, null, null);
    expect(card.replacementHandoverKm).toBeNull();
    expect(card.replacementReturnDone).toBe(false);
  });
  it('selects the checks from fc_vehicle_readings', () => {
    expect(DETAILING_COLUMNS).toContain('AS rpl_handover_km');
    expect(DETAILING_COLUMNS).toContain('AS rpl_return_done');
    expect(DETAILING_COLUMNS).toContain('AS user_read_seqs');
    expect(DETAILING_COLUMNS).toContain('AS rpl_start_seqs');
  });
});

describe('detailingCard replacement kept with the customer', () => {
  const scopes = JSON.stringify([
    { workshop: 'GBS', scope: 'Servicing', seq: 1, ccrEmail: 'ravi@goldbellcorp.com', completed: true },
    { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 2, ccrEmail: 'ravi@goldbellcorp.com', replacementKeptAt: '2026-10-07T02:00:00.000Z', replacementKeptBy: 'Ravi Kumar' },
    { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 3, ccrEmail: 'ravi@goldbellcorp.com' },
  ]);
  const me = { email: 'ravi@goldbellcorp.com', fullName: 'Ravi Kumar' };

  it('flags the pair and the current visit when the CCR declared the replacement stays out', () => {
    const card = mapDetailingRow({ ...baseRow, workshop_scopes: scopes }, me.fullName, me.email);
    expect(card.workshopPairs?.map((p) => p.replacementKept)).toEqual([false, true, false]);
    expect(card.assignedPairSeq).toBe(2);
    expect(card.replacementKeptThisVisit).toBe(true);
  });

  it('is false on a later visit that has no such stamp', () => {
    const later = JSON.parse(scopes).map((p: Record<string, unknown>) => (p.seq === 2 ? { ...p, completed: true } : p));
    const card = mapDetailingRow({ ...baseRow, workshop_scopes: JSON.stringify(later) }, me.fullName, me.email);
    expect(card.assignedPairSeq).toBe(3);
    expect(card.replacementKeptThisVisit).toBe(false);
  });
});

describe('detailingCard per-visit reading seqs', () => {
  it('lists the visits with a customer reading and those whose Start read the replacement', () => {
    expect(mapDetailingRow({ ...baseRow, user_read_seqs: '1,2,2', rpl_start_seqs: '2' }, null, null)).toMatchObject({
      customerReadVisitSeqs: [1, 2], replacementStartVisitSeqs: [2],
    });
  });
  it('keeps a legacy no-visit row as 0 and is empty without readings', () => {
    expect(parseSeqList('0,3')).toEqual([0, 3]);
    expect(parseSeqList(null)).toEqual([]);
    expect(parseSeqList('')).toEqual([]);
    expect(parseSeqList('x,-1,2')).toEqual([2]);
  });
});

describe('attachEffectiveReports', () => {
  const card = (id: string, seq: number | null) =>
    ({ ...mapDetailingRow({ ...baseRow, id }, null, null, 'completed'), assignedPairSeq: seq });
  const row = (over: Partial<EffectiveReportRow>): EffectiveReportRow => ({
    id: 'r1', detailing_job_id: 'J1', visit_seq: 2, number_of_detail: 3, major_job_claim: '$25',
    total_trip_allowance: 31, failed_at: null, approval_status: 'PENDING', ...over,
  });

  it('attaches a report only to the card whose job and visit match', () => {
    const out = attachEffectiveReports([card('J1', 1), card('J1', 2)], [row({})]);
    expect(out[0].effectiveReport).toBeNull();
    expect(out[1].effectiveReport).toEqual({
      id: 'r1', visitSeq: 2, numberOfDetail: 3, majorJobClaim: '$25',
      totalTripAllowance: 31, amendable: true, claimStatus: 'PENDING', expenses: [],
    });
  });
  it('attaches a legacy null-visit row to the job’s only card, never to a multi-visit job', () => {
    const single = attachEffectiveReports([card('J1', 1)], [row({ visit_seq: null })]);
    expect(single[0].effectiveReport?.id).toBe('r1');
    const multi = attachEffectiveReports([card('J1', 1), card('J1', 2)], [row({ visit_seq: null })]);
    expect(multi.map((c) => c.effectiveReport)).toEqual([null, null]);
  });
  it('marks failed-visit rows not amendable and normalises unknown statuses to null', () => {
    const out = attachEffectiveReports([card('J1', 2)], [row({ failed_at: new Date(), approval_status: 'weird' })]);
    expect(out[0].effectiveReport).toMatchObject({ amendable: false, claimStatus: null });
  });
  it('does not mutate the input cards', () => {
    const input = [card('J1', 2)];
    attachEffectiveReports(input, [row({})]);
    expect(input[0].effectiveReport).toBeNull();
  });
});

describe('vehicle condition prefill fields', () => {
  it('maps fleet vehicle types and the job email, trimmed', () => {
    const card = mapDetailingRow(
      { ...baseRow, veh_vehicle_type: ' VAN ', rpl_vehicle_type: 'SEDAN', user_email: ' a@b.co ' },
      null,
      null,
    );
    expect(card.vehicleType).toBe('VAN');
    expect(card.replacementVehicleType).toBe('SEDAN');
    expect(card.userEmail).toBe('a@b.co');
  });

  it('is null when the fleet rows or email are missing/blank', () => {
    const card = mapDetailingRow({ ...baseRow, veh_vehicle_type: null, rpl_vehicle_type: '', user_email: '  ' }, null, null);
    expect(card.vehicleType).toBeNull();
    expect(card.replacementVehicleType).toBeNull();
    expect(card.userEmail).toBeNull();
  });

  it('selects vehicle_type from both fleet joins and the job email', () => {
    expect(DETAILING_COLUMNS).toContain('flv.vehicle_type AS veh_vehicle_type');
    expect(DETAILING_COLUMNS).toContain('flr.vehicle_type AS rpl_vehicle_type');
    expect(DETAILING_COLUMNS).toContain('j.user_email');
  });
});

describe('detailingCard job date', () => {
  // A SQL `date` column arrives as local midnight (driver useUTC: false, SGT
  // server). Reading it through UTC would land on the day before.
  it('keeps the Singapore calendar day of a job not started yet', () => {
    const card = mapDetailingRow(
      { ...baseRow, job_date: new Date('2026-11-20T00:00:00+08:00'), date_of_actual_detail: null },
      null,
      null,
    );
    expect(card.detailDate).toBe('2026-11-20');
  });
});

describe('detailingCard visit dispatch time', () => {
  it('carries each visit’s dispatch time for the Service Breakdown Form', () => {
    const scopes = JSON.stringify([
      { workshop: 'GBS', scope: 'Accident', seq: 1, dispatchedAt: '2026-11-30T01:15:13.204Z', startedAt: '2026-11-30T01:40:00.000Z' },
      { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 2 },
    ]);
    const card = mapDetailingRow({ ...baseRow, workshop_scopes: scopes }, 'Ravi Kumar', 'ravi@goldbellcorp.com');
    expect(card.workshopPairs?.map((p) => p.dispatchedAt)).toEqual(['2026-11-30T01:15:13.204Z', null]);
  });
});

const ready = vi.hoisted(() => vi.fn());
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: ready }));

it('projects job agreements only on migrated servers', async () => {
  vi.stubEnv('AGREEMENT_SIGNING_ENABLED', '');
  ready.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect(await mobileDetailingColumns()).not.toContain('agreement_');
  expect(mapDetailingRow(baseRow, null, null)).toMatchObject({ agreementNo: null, agreementStatus: null });
  expect(await mobileDetailingColumns()).toContain('j.agreement_no, j.agreement_status');
  expect(mapDetailingRow({ ...baseRow, agreement_no: 'A', agreement_status: 'ACTIVE' }, null, null))
    .toMatchObject({ agreementNo: 'A', agreementStatus: 'ACTIVE' });
});

describe('agreementToSign (rental agreement badge)', () => {
  const mine = (o: object = {}) => ({ scope: 'Open Rental', workshop: 'Customer', ccrEmail: 'ccr@x', ...o });
  const card = (flag: unknown, pairs: object[]) =>
    mapDetailingRow({ ...baseRow, agreement_to_sign: flag, workshop_scopes: JSON.stringify(pairs) }, 'Ali', 'ccr@x');

  it('is true only when an agreement awaits and the caller holds an open handover visit', () => {
    expect(card(1, [mine()]).agreementToSign).toBe(true);
    expect(card(1, [mine({ scope: 'Open-Close Rental' })]).agreementToSign).toBe(true);
    expect(card(1, [mine({ deliveredAt: '2026-12-17T01:00:00Z' })]).agreementToSign).toBe(true);
    expect(card(0, [mine()]).agreementToSign).toBe(false);
    expect(card(undefined, [mine()]).agreementToSign).toBe(false);
    expect(card(1, [mine({ completed: true })]).agreementToSign).toBe(false);
    expect(card(1, [mine({ ccrEmail: 'other@x' })]).agreementToSign).toBe(false);
    expect(card(1, [mine({ scope: 'Close Rental' })]).agreementToSign).toBe(false);
  });

  it('shows an awaiting rental without signing legs until the job closes', () => {
    const row = { ...baseRow, agreement_to_sign: 1, workshop_scopes: null, job_type: 'Open Rental', status: 'IN_PROGRESS' };
    expect(mapDetailingRow(row, 'Ali', 'ccr@x').agreementToSign).toBe(true);
    expect(mapDetailingRow({ ...row, status: 'CANCELLED' }, 'Ali', 'ccr@x').agreementToSign).toBe(false);
  });

  it('never shows on history cards or a completed job', () => {
    const pairs = JSON.stringify([mine()]);
    const row = { ...baseRow, agreement_to_sign: 1, workshop_scopes: pairs };
    expect(mapDetailingRow(row, 'Ali', 'ccr@x', 'completed').agreementToSign).toBe(false);
    expect(mapDetailingRow({ ...row, status: 'COMPLETED' }, 'Ali', 'ccr@x').agreementToSign).toBe(false);
    expect(mapDetailingRow(row, 'Ali', 'ccr@x', 'active').agreementToSign).toBe(true);
  });
});

describe('mobileDetailingColumns — agreement signing column', () => {
  beforeEach(() => {
    resetSigningCardProbe();
    probe.pool.mockReset().mockResolvedValue({});
    probe.schema.mockReset();
    ready.mockResolvedValue(false);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('flag off: no probe, no column', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', '');
    expect(await mobileDetailingColumns()).not.toContain('agreement_to_sign');
    expect(probe.schema).not.toHaveBeenCalled();
  });

  it('flag on, schema ready: column appended', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    probe.schema.mockResolvedValue(true);
    expect(await mobileDetailingColumns()).toContain(AGREEMENT_TO_SIGN_COLUMN);
  });

  it('flag on, schema missing: no column, and no second probe within the hold', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    probe.schema.mockResolvedValue(false);
    expect(await mobileDetailingColumns()).not.toContain('agreement_to_sign');
    expect(await mobileDetailingColumns()).not.toContain('agreement_to_sign');
    expect(probe.schema).toHaveBeenCalledTimes(1);
  });

  it('probes again once the hold has passed', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    probe.schema.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await mobileDetailingColumns();
    now.mockReturnValue(1_000_000 + SIGNING_PROBE_RETRY_MS);
    expect(await mobileDetailingColumns()).toContain(AGREEMENT_TO_SIGN_COLUMN);
  });

  it('flag on, probe throws: logged, no column, never rejects', async () => {
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    probe.pool.mockRejectedValue(new Error('db down'));
    expect(await mobileDetailingColumns()).not.toContain('agreement_to_sign');
    expect(log).toHaveBeenCalledWith('[agreement-signing] card schema probe failed', expect.any(Error));
  });

  it('looks only for awaiting signings of the same job', () => {
    expect(AGREEMENT_TO_SIGN_COLUMN).toContain("s.job_id = j.id AND s.status = 'awaiting'");
    expect(AGREEMENT_TO_SIGN_COLUMN).toContain('AS agreement_to_sign');
  });
});
