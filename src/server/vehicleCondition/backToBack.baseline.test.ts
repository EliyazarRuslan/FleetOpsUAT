import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';

// Task 4 (c): a Back-To-Back B job's Replacement · In takes A's plate from, and
// compares with, the PARENT job voucher's Replacement · Out. Every other case
// keeps its own voucher only.
const m = vi.hoisted(() => ({
  findBaseline: vi.fn(), findPreopenBaseline: vi.fn(),
  access: vi.fn(), job: vi.fn(), fleet: vi.fn(), agreements: vi.fn(), readings: vi.fn(), signed: vi.fn(), handOver: vi.fn(),
}));
vi.mock('./store.read', () => ({ findBaseline: m.findBaseline }));
vi.mock('@/server/preopen/baseline', () => ({ findPreopenBaseline: m.findPreopenBaseline }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.access }));
vi.mock('@/server/vehicleReadings/latest', () => ({ listLatestReadings: m.readings }));
vi.mock('./prefillQueries', () => ({ loadPrefillJob: m.job, loadFleetInfo: m.fleet, loadAgreements: m.agreements, loadSignedStagePlates: m.signed }));
vi.mock('@/server/backToBack/handOver', () => ({ backToBackHandOverVoucherId: m.handOver }));

import { baselineFor } from './api';
import { buildPrefill } from './prefill';
import { loadVoucherPrefill, resolveSectionContext } from './sectionContext';

const REPL_IN = { role: 'CHECK_IN', vehicle: 'REPLACEMENT', baselineFrom: 'repl-out' } as never;
const RENTAL_CLOSE = { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' } as never;
const POOL = { request: vi.fn() } as never;
const USER = { id: 'mu-1', email: 'a@b.c', fullName: 'Ahmad', role: 'ccr' };
const exchange = getVoucherTemplate('exchange-commercial');
/** B job's own voucher (id 50); the parent (R) job's voucher is 35. */
const B_VOUCHER = { id: 50, jobId: 'job-B', vehicleNumber: 'SGB2222B' };

beforeEach(() => {
  vi.clearAllMocks();
  m.findBaseline.mockResolvedValue(null);
  m.access.mockResolvedValue('OK');
  m.readings.mockResolvedValue([]);
  m.job.mockResolvedValue({ vehicleNumber: 'SGB2222B', vehicleModel: 'Hiace', replacementVehicle: 'SLA1111A', replacementVehicleModel: 'NV200', userEmail: null });
  m.fleet.mockResolvedValue(new Map());
  m.agreements.mockResolvedValue(new Map());
  m.signed.mockImplementation(async (_pool: unknown, voucherId: number) =>
    voucherId === 35 ? new Map([['repl-out', 'SLA1111A'], ['cust-in', 'SGR0000R']]) : new Map());
  m.handOver.mockResolvedValue(null);
});

describe('baselineFor — Back-To-Back B job', () => {
  it("Replacement · In compares with the parent voucher's Replacement · Out only", async () => {
    await baselineFor(REPL_IN, 50, 'SLA1111A', { callerOnJob: true, handOverVoucherId: 35 });
    expect(m.findBaseline).toHaveBeenCalledWith({
      vehicleNumber: 'SLA1111A', sameVoucher: { voucherId: 35, sectionKey: 'repl-out' }, sameVoucherOnly: true,
    });
  });

  it('no hand-over voucher → its own voucher only (unchanged)', async () => {
    await baselineFor(REPL_IN, 50, 'SLA1111A', { callerOnJob: true, handOverVoucherId: null });
    expect(m.findBaseline).toHaveBeenCalledWith({
      vehicleNumber: 'SLA1111A', sameVoucher: { voucherId: 50, sectionKey: 'repl-out' }, sameVoucherOnly: true,
    });
  });

  it('a caller not on the job never gets the other voucher', async () => {
    await baselineFor(REPL_IN, 50, 'SLA1111A', { callerOnJob: false, handOverVoucherId: 35 });
    expect(m.findBaseline).toHaveBeenCalledWith(expect.objectContaining({ sameVoucher: { voucherId: 50, sectionKey: 'repl-out' } }));
  });

  it('a customer-car stage ignores it (rental close keeps its fall back)', async () => {
    await baselineFor(RENTAL_CLOSE, 50, 'SNB1', { callerOnJob: true, handOverVoucherId: 35 });
    expect(m.findBaseline).toHaveBeenCalledWith({ vehicleNumber: 'SNB1', sameVoucher: { voucherId: 50, sectionKey: 'open' } });
  });
});

describe('prefill — Back-To-Back B job', () => {
  const base = {
    template: exchange, voucherVehicleNumber: 'SGB2222B', fleet: new Map(), agreements: new Map(), readings: [],
    job: { vehicleNumber: 'SGB2222B', vehicleModel: null, replacementVehicle: 'SLA9999Z', replacementVehicleModel: null, userEmail: null },
  };
  const plateOf = (sections: ReturnType<typeof buildPrefill>, key: string) => sections.find((s) => s.sectionKey === key)?.vehicleNumber;

  it("Replacement · In takes A's plate from the parent voucher's signed Replacement · Out", () => {
    const sections = buildPrefill({ ...base, handOverPlates: new Map([['repl-out', 'SLA1111A']]) });
    expect(plateOf(sections, 'repl-in')).toBe('SLA1111A');
    // The customer car stages are about B, never R from the parent voucher.
    expect(plateOf(sections, 'cust-in')).toBe('SGB2222B');
  });

  it("this voucher's own signed hand-over still wins; none at all → the job's replacement", () => {
    const own = buildPrefill({ ...base, signedPlates: new Map([['repl-out', 'SLA2222B']]), handOverPlates: new Map([['repl-out', 'SLA1111A']]) });
    expect(plateOf(own, 'repl-in')).toBe('SLA2222B');
    expect(plateOf(buildPrefill(base), 'repl-in')).toBe('SLA9999Z');
  });
});

describe('loadVoucherPrefill / resolveSectionContext — Back-To-Back B job', () => {
  it("B job: hand-over voucher found → its plates prefill Replacement · In and it is handed to the baseline", async () => {
    m.handOver.mockResolvedValue(35);
    const prefill = await loadVoucherPrefill(POOL, exchange, B_VOUCHER, USER, { withReadings: false });
    expect(m.handOver).toHaveBeenCalledWith(POOL, 'job-B');
    expect(prefill.handOverVoucherId).toBe(35);
    expect(prefill.sections.find((s) => s.sectionKey === 'repl-in')?.vehicleNumber).toBe('SLA1111A');
    const ctx = await resolveSectionContext(POOL, exchange, B_VOUCHER, 'repl-in', USER, 1);
    expect(ctx).toMatchObject({ vehicleNumber: 'SLA1111A', handOverVoucherId: 35, jobId: 'job-B' });
  });

  it('normal job: no hand-over voucher, nothing extra read or returned', async () => {
    const prefill = await loadVoucherPrefill(POOL, exchange, B_VOUCHER, USER, { withReadings: false });
    expect(prefill).not.toHaveProperty('handOverVoucherId');
    expect(m.signed).toHaveBeenCalledTimes(1);
  });

  it('caller not on the job → no lookup', async () => {
    m.access.mockResolvedValue('FORBIDDEN');
    await loadVoucherPrefill(POOL, exchange, B_VOUCHER, USER, { withReadings: false });
    expect(m.handOver).not.toHaveBeenCalled();
  });

  it('a failed lookup is logged and the voucher keeps its own hand-over', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.handOver.mockRejectedValue(new Error('db down'));
    const prefill = await loadVoucherPrefill(POOL, exchange, B_VOUCHER, USER, { withReadings: false });
    expect(prefill).not.toHaveProperty('handOverVoucherId');
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
