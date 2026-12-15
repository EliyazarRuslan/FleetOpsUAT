import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { agreementStatusLabel, isLiveAgreementStatus } from '@/lib/agreementStatus';

const m = vi.hoisted(() => ({
  state: vi.fn(), pool: vi.fn(), query: vi.fn(), input: vi.fn(), cancel: vi.fn(),
}));
vi.mock('@/lib/maximoDb', () => ({ maximoDbState: m.state, getMaximoDbPool: m.pool }));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  m.state.mockReturnValue({ kind: 'ready' });
  m.pool.mockResolvedValue({ request: () => m });
  m.query.mockResolvedValue({ recordset: [] });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('labels revisions, unknown codes and missing status safely', () => {
  expect(agreementStatusLabel('PNDREV')).toBe('Pending revision');
  expect(agreementStatusLabel('NEW_CODE')).toBe('New Code');
  expect(agreementStatusLabel(null)).toBeNull();
  for (const status of ['COMPLETE','TERMINATED','CANCEL','EXPIRE','CLOSE','INACTIVE','REVISED',null])
    expect(isLiveAgreementStatus(status)).toBe(false);
  expect(isLiveAgreementStatus('SUSPND')).toBe(true);
});

it('avoids SQL for invalid plates and incomplete configuration', async () => {
  const api = await import('./agreementLookup');
  m.state.mockReturnValue({ kind: 'incomplete' });
  expect(await api.lookupAgreementByPlate('bad')).toEqual({ kind: 'none' });
  expect(await api.lookupAgreementByPlate('S1')).toEqual({ kind: 'unavailable', reason: 'unconfigured' });
  await expect(api.lookupAgreementStatuses(['N'])).rejects.toMatchObject({ reason: 'unconfigured' });
  expect(m.pool).not.toHaveBeenCalled();
});

it('shares requests, parameterises tenant and plate, expires hits and misses and bypasses cache', async () => {
  vi.useFakeTimers();
  const { lookupAgreementByPlate: lookup } = await import('./agreementLookup');
  m.query.mockResolvedValueOnce({ recordset: [{ plate: 'S1', agreementNo: 'N', status: 'ACTIVE' }] });
  const [a,b] = await Promise.all([lookup(' s-1'), lookup('S1')]);
  expect(a).toEqual({ kind: 'found', agreementNo: 'N', status: 'ACTIVE', live: true });
  expect(b).toEqual(a);
  vi.advanceTimersByTime(59999);
  expect(await lookup('S1')).toEqual(a);
  expect(m.query).toHaveBeenCalledTimes(1);
  expect(m.query.mock.calls[0][0]).toMatch(/OUTER APPLY[\s\S]+revisionnum DESC/i);
  expect(m.input.mock.calls.map(c => c[2])).toEqual(expect.arrayContaining(['GBCR','S1']));
  vi.advanceTimersByTime(1);
  expect(await lookup('S1')).toEqual({ kind: 'none' });
  await lookup('S1');
  vi.advanceTimersByTime(30000);
  await lookup('S1');
  await lookup('S1', { fresh: true });
  expect(m.query).toHaveBeenCalledTimes(4);
});

it('chunks unique keys and maps latest statuses', async () => {
  const api = await import('./agreementLookup');
  await api.lookupAgreementsByPlates(Array.from({length:201}, (_,i) => 'S'+i));
  expect(m.query).toHaveBeenCalledTimes(2);
  m.query.mockResolvedValueOnce({recordset:[{agreementNo:'N',status:'COMPLETE'}]});
  expect(await api.lookupAgreementStatuses(['N','N'])).toEqual(new Map([['N','COMPLETE']]));
  expect(m.query).toHaveBeenCalledTimes(3);
});

it('cancels slow queries, opens the breaker and retries after cooldown', async () => {
  vi.useFakeTimers();
  const log = vi.spyOn(console,'error').mockImplementation(() => {});
  const { lookupAgreementByPlate: lookup } = await import('./agreementLookup');
  m.query.mockImplementationOnce(() => new Promise(() => {})).mockRejectedValue(new Error('private'));
  const pending = lookup('S1');
  await vi.advanceTimersByTimeAsync(2500);
  expect(await pending).toEqual({kind:'unavailable',reason:'unreachable'});
  expect(m.cancel).toHaveBeenCalled();
  await lookup('S1'); await lookup('S1'); await lookup('S1');
  expect(m.query).toHaveBeenCalledTimes(3);
  expect(log).toHaveBeenCalledWith('[agreement] Maximo lookup failed:', 'private');
  expect(log).toHaveBeenCalledWith('[agreement] Maximo lookup failed:', 'unreachable (timeout)');
  expect(log).toHaveBeenCalledWith('[agreement] Maximo lookup failed:', 'paused for 30 s after repeated failures');
  vi.advanceTimersByTime(30000);
  await lookup('S1');
  expect(m.query).toHaveBeenCalledTimes(4);
});

it('does not offer a Maximo number that a job could not save', async () => {
  const api = await import('./agreementLookup');
  m.query.mockResolvedValueOnce({ recordset: [
    { plate: 'S1', agreementNo: 'A&B', status: 'ACTIVE' }, { plate: 'S2', agreementNo: ' ccvl-1/2_3 ', status: 'ACTIVE' },
  ] });
  const found = await api.lookupAgreementsByPlates(['S1', 'S2']);
  expect(found.has('S1')).toBe(false);
  expect(found.get('S2')).toMatchObject({ agreementNo: 'CCVL-1/2_3' });
});

it('never starts SQL when the pool connects after the deadline', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { lookupAgreementByPlate } = await import('./agreementLookup');
  const pool = Promise.withResolvers<{ request: () => typeof m }>();
  m.pool.mockReturnValueOnce(pool.promise);
  const pending = lookupAgreementByPlate('S1');
  await vi.advanceTimersByTimeAsync(2500);
  expect(await pending).toEqual({ kind: 'unavailable', reason: 'unreachable' });
  pool.resolve({ request: () => m });
  await vi.advanceTimersByTimeAsync(1);
  expect(m.query).not.toHaveBeenCalled();
});
