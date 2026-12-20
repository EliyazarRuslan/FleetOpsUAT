import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FareResult } from '@/lib/limousineRates';
import { chargeLinesOf, createLimousineJob, deleteBooking, fetchList, saveEditedJob, unassignBooking } from './jobFormRequests';
import type { NewJobResult } from './newJob';

const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
const stubFetch = (...replies: Response[]) => {
  const fetchMock = vi.fn();
  replies.forEach((r) => fetchMock.mockResolvedValueOnce(r));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const priced: FareResult = { ok: true, totalCents: 9000, lines: [
  { chargeType: 'BASE_FARE', description: 'Base', cents: 10000 },
  { chargeType: 'DISCOUNT', description: 'Discount', cents: -1000 },
] } as FareResult;
const readyJob = { ok: true, body: { guestName: 'G' }, fare: { serviceType: 'TRANSFER', pickupDate: '2026-01-01', pickupTime: '', pickups: [], dropoffs: [], vehicleType: 'Sedan' } } as unknown as NewJobResult;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('chargeLinesOf', () => {
  it('stores amounts as positive dollars', () => {
    expect(chargeLinesOf(priced)?.map((l) => [l.chargeType, l.amount])).toEqual([['BASE_FARE', '100.00'], ['DISCOUNT', '10.00']]);
    expect(chargeLinesOf(null)).toBeNull();
    expect(chargeLinesOf({ ok: false, error: 'x' })).toBeNull();
  });
});

describe('saveEditedJob', () => {
  it('rejects an incomplete job before calling the server', async () => {
    const fetchMock = stubFetch();
    await expect(saveEditedJob({ id: 'j1', jobCode: null }, { ok: false, errors: ['Pick an account.'] }, { farmOut: false, subcon: null, cost: null })).rejects.toThrow('Pick an account.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the server error of a failed save', async () => {
    stubFetch(reply(400, { error: 'Bad date' }));
    await expect(saveEditedJob({ id: 'j1', jobCode: null }, readyJob, { farmOut: false, subcon: null, cost: null })).rejects.toThrow('Bad date');
  });

  it('saves, then clears the subcon cost of an In-House job (a failure there is only logged)', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = stubFetch(reply(200, { success: true, data: { jobCode: 'ABC' } }), reply(500, {}));
    await expect(saveEditedJob({ id: 'j1', jobCode: null }, readyJob, { farmOut: false, subcon: null, cost: null })).resolves.toEqual({ jobCard: null, completed: false });
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init.method])).toEqual([['/api/bookings/j1', 'PUT'], ['/api/bookings/j1/subcon-cost', 'DELETE']]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('complete');
    expect(error).toHaveBeenCalled();
  });

  it('Status → Completed sends complete and reports the job Completed', async () => {
    const fetchMock = stubFetch(reply(200, { success: true, data: { jobCode: 'ABC', completed: true } }), reply(200, { success: true }));
    await expect(saveEditedJob({ id: 'j1', jobCode: null }, readyJob, { farmOut: false, subcon: null, cost: null }, true)).resolves.toEqual({ jobCard: null, completed: true });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ guestName: 'G', complete: true });
  });
});

describe('createLimousineJob', () => {
  it('creates the job, then saves its charges; an unsaved part is a warning', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = stubFetch(reply(201, { success: true, data: { id: 'new1', jobCode: 'XYZ' } }), reply(200, { success: false, error: 'locked' }));
    const result = await createLimousineJob({ job: readyJob, claimingCredit: true, charges: priced, farmOut: false, subcon: null, subconCost: null, files: [] });
    expect(result).toEqual({ jobCode: 'XYZ', warnings: ['charges not saved (locked)'] });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ guestName: 'G', claimMasterCredit: true });
    expect(fetchMock.mock.calls[1][0]).toBe('/api/bookings/new1/charges');
  });

  it('warns about unpriced charges and subcon cost', async () => {
    stubFetch(reply(201, { success: true, data: { id: 'new1', jobCode: null } }));
    const result = await createLimousineJob({ job: readyJob, claimingCredit: false, charges: null, farmOut: true, subcon: { id: 's1', name: 'Sub' }, subconCost: null, files: [] });
    expect(result.warnings).toEqual(['charges not priced — set them in Edit Charges', 'subcon cost not priced']);
  });

  it('fails without the created job', async () => {
    stubFetch(reply(200, { success: true }));
    await expect(createLimousineJob({ job: readyJob, claimingCredit: false, charges: null, farmOut: false, subcon: null, subconCost: null, files: [] })).rejects.toThrow('Unable to create job');
  });
});

describe('delete / unassign / lists', () => {
  it('shows the server error, else the fallback', async () => {
    stubFetch(reply(409, { error: 'Already completed' }));
    await expect(deleteBooking('j1')).rejects.toThrow('Already completed');
    stubFetch(reply(500, {}));
    await expect(unassignBooking('j1')).rejects.toThrow('Unable to unassign job');
  });

  it('reads a list, with its own message on an HTTP error', async () => {
    stubFetch(reply(200, { data: [1] }));
    await expect(fetchList('/x', 'Unable to load x')).resolves.toEqual({ data: [1] });
    stubFetch(reply(500, { error: 'server text' }));
    await expect(fetchList('/x', 'Unable to load x')).rejects.toThrow('Unable to load x');
  });
});
