// C1 (final review, rental voucher split): on an Open-Close trip the job names
// the car going out (SNB1111A) while the one-leg Close voucher is about the car
// coming back (SNB2222B). The condition PUT must save the Close's check-in
// under SNB2222B — its plate, diagram and agreement — and compare it with
// SNB2222B's own check-out, never the job car's. Real section context, prefill
// and baselineFor; only the data layer is stubbed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { findVoucherTemplate } from '@/lib/vehicleVouchers/registry';

const m = vi.hoisted(() => ({
  voucherPlate: 'SNB2222B' as string | null,
  findBaseline: vi.fn(async (q: { vehicleNumber: string }) => ({ id: `checkout-of-${q.vehicleNumber}` })),
  upsertCondition: vi.fn(async (...args: unknown[]) => ({ id: 'cond-new', args })),
}));

vi.mock('@/lib/db', () => ({ getPool: vi.fn(async () => ({})), getReadPool: vi.fn(async () => ({})), sql: {} }));
vi.mock('@/lib/vehicleCondition/flag', () => ({ conditionEnabled: () => true }));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, remaining: 9, resetIn: 0, justTripped: false })),
}));
vi.mock('@/lib/mobile-auth', () => ({
  getMobileUserFromRequest: vi.fn(async () => ({ id: 'mu-1', email: 'ccr@x.test', fullName: 'Ahmad', role: 'ccr' })),
}));
vi.mock('@/server/vehicleVoucherForms/access', () => ({
  voucherCallerOf: (u: { id: string }) => ({ mobileUserId: u.id }),
  getVoucherFormForCaller: vi.fn(async (id: number) => ({
    createdByMobileUser: 'mu-1',
    form: {
      id, voucherType: 'rental-st-close-passenger', status: 'DRAFT', jobId: 'job-1', vehicleNumber: m.voucherPlate,
      formData: {}, signatures: [], sectionLocks: null,
    },
  })),
}));
vi.mock('@/server/vehicleVoucherForms/store', () => ({ findTemplate: (id: string) => findVoucherTemplate(id) }));
vi.mock('@/server/vehicleCondition/store', async () => {
  const { ConditionError } = await vi.importActual<typeof import('@/server/vehicleCondition/errors')>('@/server/vehicleCondition/errors');
  return {
    ConditionError,
    conditionSpecFor: (tpl: { sections: { key: string; condition?: unknown }[] }, key: string) =>
      tpl.sections.find((s) => s.key === key)?.condition ?? null,
    upsertCondition: m.upsertCondition,
  };
});
vi.mock('@/server/vehicleCondition/store.read', () => ({ findBaseline: m.findBaseline }));
vi.mock('@/server/vehicleCondition/api', async () => {
  const actual = await vi.importActual<typeof import('@/server/vehicleCondition/api')>('@/server/vehicleCondition/api');
  // baselineFor stays real; the view / compare of the stubbed rows are not under test here.
  return { ...actual, mobileConditionView: (c: unknown) => c, compareWith: () => null };
});
vi.mock('@/server/vehicleCondition/prefillQueries', () => ({
  loadPrefillJob: vi.fn(async () => ({
    vehicleNumber: 'SNB1111A', vehicleModel: 'Toyota Hiace', replacementVehicle: null, replacementVehicleModel: null, userEmail: null,
  })),
  loadFleetInfo: vi.fn(async () => new Map([
    ['SNB1111A', { vehicleType: 'VAN', model: 'Hiace' }],
    ['SNB2222B', { vehicleType: 'SEDAN', model: 'Corolla Altis' }],
  ])),
  loadAgreements: vi.fn(async () => new Map([
    ['SNB1111A', { agreementNo: 'AG-OUT', customerEmail: null }],
    ['SNB2222B', { agreementNo: 'AG-BACK', customerEmail: null }],
  ])),
  loadSignedStagePlates: vi.fn(async () => new Map()),
}));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: vi.fn(async () => 'OK') }));
vi.mock('@/server/backToBack/handOver', () => ({ backToBackHandOverVoucherId: vi.fn(async () => null) }));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: vi.fn(async () => []) }));

import { PUT } from './route';

const BODY = {
  id: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  odometerKm: 1500, energy: 'FUEL', fuelEighths: 6, batteryPct: null,
  remarks: '', gps: { status: 'DENIED' },
  capturedAt: '2026-12-10T02:00:00.000Z', marks: [],
};

const put = () => PUT(
  new NextRequest('http://x/api/mobile/voucher-forms/41/conditions/close', {
    method: 'PUT', body: JSON.stringify(BODY), headers: { authorization: 'Bearer t' },
  }),
  { params: Promise.resolve({ id: '41', sectionKey: 'close' }) },
);

type UpsertContext = { vehicleNumber: string; diagramType: string; agreementNo: string | null; baselineConditionId: string | null };
const savedWith = (): UpsertContext => m.upsertCondition.mock.calls[0][4] as UpsertContext;

beforeEach(() => {
  vi.clearAllMocks();
  m.voucherPlate = 'SNB2222B';
});

describe('PUT condition — Close of the car coming back (C1)', () => {
  it('saves the check-in under the Close’s own car and compares with that car’s check-out', async () => {
    const res = await put();
    expect(res.status).toBe(200);
    expect(m.findBaseline).toHaveBeenCalledWith(expect.objectContaining({ vehicleNumber: 'SNB2222B' }));
    expect(savedWith()).toMatchObject({
      vehicleNumber: 'SNB2222B', diagramType: 'CAR', agreementNo: 'AG-BACK', baselineConditionId: 'checkout-of-SNB2222B',
    });
  });

  it('a Close of the job’s own car still saves under the job car', async () => {
    m.voucherPlate = 'SNB1111A';
    expect((await put()).status).toBe(200);
    expect(m.findBaseline).toHaveBeenCalledWith(expect.objectContaining({ vehicleNumber: 'SNB1111A' }));
    expect(savedWith()).toMatchObject({ vehicleNumber: 'SNB1111A', diagramType: 'VAN', agreementNo: 'AG-OUT' });
  });
});
