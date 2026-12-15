import { beforeEach, expect, it, vi } from 'vitest';
import { refreshJobAgreements, runAgreementRefresh } from './agreementRefresh';
import { decideAgreement, patchAgreement, agreementInput } from './agreementWrite';

const m = vi.hoisted(() => ({
  state: vi.fn(), read: vi.fn(), write: vi.fn(), audit: vi.fn(), push: vi.fn(),
  plates: vi.fn(), statuses: vi.fn(), lookup: vi.fn(),
}));
vi.mock('@/lib/maximoDb', () => ({ maximoDbState: m.state, getMaximoDbPool: vi.fn() }));
vi.mock('@/lib/db', () => {
  const pool = (query: typeof m.read) => async () => ({ request: () => ({ input(){return this;}, query }) });
  return { getReadPool: pool(m.read), getPool: pool(m.write), sql: { VarChar: vi.fn(), NVarChar: vi.fn() } };
});
vi.mock('@/server/audit', () => ({ logActionAudit: m.audit }));
vi.mock('@/server/events', () => ({ pushJobUpdated: m.push }));
vi.mock('@/server/maximo/agreementLookup', () => ({
  lookupAgreementsByPlates: m.plates, lookupAgreementStatuses: m.statuses, lookupAgreementByPlate: m.lookup,
}));
const hit = { kind: 'found', agreementNo:'N', status:'ACTIVE', live:true };
const blank = { id:'j', vehicle_number:'S1', agreement_no:null, agreement_source:null, agreement_status:null, agreement_checked_at:null };
const manual = { ...blank, agreement_no:'M', agreement_source:'MANUAL' as const, agreement_status:'OPEN' };
beforeEach(() => {
  vi.resetAllMocks();
  m.read.mockResolvedValue({recordset:[blank]});
  m.write.mockResolvedValue({recordset:[{agreement_checked_at:new Date()}],rowsAffected:[1]});
  m.lookup.mockResolvedValue(hit);
  m.plates.mockResolvedValue(new Map([['S1',hit]]));
  m.statuses.mockResolvedValue(new Map());
});
it('skips an unconfigured cron without reading the platform and runs when configured', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    m.state.mockReturnValueOnce({ kind: 'unset' }).mockReturnValueOnce({ kind: 'ready' });
    await runAgreementRefresh();
    expect(log).toHaveBeenCalledTimes(1);
    expect(m.read).not.toHaveBeenCalled();
    await runAgreementRefresh();
    expect(m.write).toHaveBeenCalledTimes(1);
  } finally { log.mockRestore(); }
});

it('fills live only and audits as the sync actor before notifying tabs', async () => {
  expect(await refreshJobAgreements({})).toMatchObject({scanned:1,filled:1,unavailable:0});
  expect(m.read.mock.calls[0][0]).toMatch(/TOP[ (]+500[\s\S]+ORDER BY agreement_checked_at/i);
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({fullName:'Maximo sync'}),expect.objectContaining({newValue:'N'}));
  expect(m.push).toHaveBeenCalledWith({id:'j'});
  expect(propagate).toHaveBeenCalledWith('j', null, 'N');
});
it('keeps manual numbers, clears vanished statuses, reports the plate separately', async () => {
  m.read.mockResolvedValue({recordset:[manual]});
  const r = await refreshJobAgreements({jobIds:['j'],fresh:true});
  expect(r.statusChanged).toBe(1);
  expect(r.jobs?.[0]).toMatchObject({agreementNo:'M', agreementStatus:null, maximo:hit});
  expect(m.push).not.toHaveBeenCalled();
});
it('only stamps ended results and never writes after an outage', async () => {
  m.plates.mockResolvedValue(new Map([['S1',{...hit,live:false,status:'CLOSE'}]]));
  expect((await refreshJobAgreements({})).filled).toBe(0);
  expect(m.write).toHaveBeenCalledTimes(1);
  expect(m.audit).not.toHaveBeenCalled();
  m.plates.mockRejectedValue({reason:'unreachable'});
  expect((await refreshJobAgreements({})).unavailable).toBe(1);
  expect(m.write).toHaveBeenCalledTimes(1);
});
it('skips recent checks and guards concurrent edits', async () => {
  m.read.mockResolvedValueOnce({recordset:[{...blank,agreement_checked_at:new Date()}]});
  await refreshJobAgreements({jobIds:['j']});
  expect(m.lookup).not.toHaveBeenCalled();
  expect(m.write).not.toHaveBeenCalled();
  m.write.mockResolvedValueOnce({recordset:[],rowsAffected:[0]});
  await refreshJobAgreements({});
  expect(m.push).not.toHaveBeenCalled();
  expect(m.audit).not.toHaveBeenCalled();
});
it('validates numbers and derives provenance and status', async () => {
  expect(agreementInput.parse(' a b/1-_ ')).toBe('AB/1-_');
  expect(agreementInput.safeParse('a<b').success).toBe(false);
  expect(await decideAgreement('S1','')).toMatchObject({no:'N',source:'MAXIMO',checked:true});
  m.statuses.mockResolvedValue(new Map([['M','CANCEL']]));
  expect(await decideAgreement('S1','M')).toEqual({no:'M',source:'MANUAL',checked:true,status:'CANCEL'});
  m.lookup.mockResolvedValue({kind:'unavailable'});
  expect(await decideAgreement('S1','M')).toEqual({no:'M',source:'MANUAL',status:null,checked:false});
});
it('limits create wait even when the pool stalls', async () => {
  vi.useFakeTimers();
  try {
    m.lookup.mockReturnValue(new Promise(() => {}));
    const p = decideAgreement('S1','');
    await vi.advanceTimersByTimeAsync(1500);
    expect(await p).toMatchObject({no:null,checked:false});
  } finally { vi.useRealTimers(); }
});
it('preserves manual on plate changes, replaces auto, and clears explicitly', async () => {
  expect(await patchAgreement(manual,{vehicleNumber:'S2'})).toBeNull();
  expect(await patchAgreement({...manual,agreement_source:'MAXIMO'},{vehicleNumber:'S2'})).toMatchObject({no:'N'});
  // A cleared number is remembered as a person's choice; clearing an already blank job changes nothing.
  expect(await patchAgreement(manual,{agreementNo:''})).toEqual({no:null,status:null,source:'MANUAL',checked:false});
  expect(await patchAgreement(blank,{agreementNo:''})).toBeNull();
});
const keptBlank = { ...blank, agreement_source:'MANUAL' as const };
it('leaves a deliberately cleared agreement blank in the background and on request', async () => {
  m.read.mockResolvedValue({recordset:[keptBlank]});
  expect(await refreshJobAgreements({})).toMatchObject({scanned:1,filled:0});
  expect(m.plates).not.toHaveBeenCalled();
  const r = await refreshJobAgreements({jobIds:['j'],fresh:true});
  expect(r.jobs?.[0]).toMatchObject({agreementNo:null, maximo:hit});
  expect(m.push).not.toHaveBeenCalled();
});
it('refreshes without filling for someone who may not edit, and names who asked in the audit', async () => {
  const asker = { userId: 7, email: 'a@b.c', fullName: 'Asker' };
  expect((await refreshJobAgreements({jobIds:['j'],fresh:true,fill:false,actor:asker})).filled).toBe(0);
  expect(m.audit).not.toHaveBeenCalled();
  expect((await refreshJobAgreements({jobIds:['j'],fresh:true,actor:asker})).filled).toBe(1);
  expect(m.audit).toHaveBeenCalledWith(asker, expect.objectContaining({newValue:'N'}));
});
it('never touches a finished job, even when asked for it by id', async () => {
  m.read.mockResolvedValue({recordset:[{...blank,closed:1}]});
  const r = await refreshJobAgreements({jobIds:['j'],fresh:true});
  expect(r.jobs?.[0]).toMatchObject({agreementNo:null, maximo:{kind:'skipped'}});
  expect(m.read.mock.calls[0][0]).toMatch(/CASE WHEN status IN \(@t0,@t1,@t2\) THEN 1 ELSE 0 END AS closed/);
  expect(m.lookup).not.toHaveBeenCalled();
  expect(m.write).not.toHaveBeenCalled();
});
it('carries on with the next job when one fails in the background, and reports the failure to a person', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    m.read.mockResolvedValue({recordset:[blank, {...blank, id:'j2'}]});
    m.write.mockRejectedValueOnce(new Error('deadlock'));
    expect(await refreshJobAgreements({})).toMatchObject({scanned:2, filled:1, failed:1});
    expect(log).toHaveBeenCalledWith('[agreement-refresh] job failed:', 'j', 'deadlock');
    m.read.mockResolvedValue({recordset:[blank]});
    m.write.mockRejectedValueOnce(new Error('deadlock'));
    await expect(refreshJobAgreements({jobIds:['j'],fresh:true})).rejects.toThrow('deadlock');
  } finally { log.mockRestore(); }
});
it('still updates vouchers and tabs when the audit write fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    m.audit.mockRejectedValueOnce(new Error('audit down'));
    expect((await refreshJobAgreements({})).filled).toBe(1);
    expect(m.push).toHaveBeenCalledWith({id:'j'});
    expect(log).toHaveBeenCalledWith('[agreement-refresh] audit failed:', 'j', 'audit down');
  } finally { log.mockRestore(); }
});

it('batches only missing numbers by plate and keeps existing numbers even when their status ends', async () => {
  m.read.mockResolvedValue({ recordset: [blank, { ...manual, id: 'j2', vehicle_number: 'S2', agreement_source: 'MAXIMO' }] });
  m.statuses.mockResolvedValue(new Map([['M', 'COMPLETE']]));
  expect(await refreshJobAgreements({})).toMatchObject({ scanned: 2, filled: 1, statusChanged: 1 });
  expect(m.plates).toHaveBeenCalledWith(['S1']);
  expect(m.statuses).toHaveBeenCalledWith(['M']);
  expect(m.write.mock.calls[1][0]).not.toContain('agreement_no = @no');
  expect(m.push).toHaveBeenCalledTimes(1);
});

const ready = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: ready }));

it('skips cron and direct refresh before migration', async () => {
  ready.mockResolvedValueOnce(false).mockResolvedValueOnce(false);
  m.state.mockReturnValue({ kind: 'ready' });
  await runAgreementRefresh();
  expect((await refreshJobAgreements()).scanned).toBe(0);
  expect(m.read).not.toHaveBeenCalled();
});

const propagate = vi.hoisted(() => vi.fn());
vi.mock('@/server/vehicleVoucherForms/jobAgreement', () => ({ propagateAgreementToDraftVouchers: propagate }));

it('keeps a persisted job when notification or voucher propagation fails', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    m.push.mockImplementationOnce(() => { throw new Error('socket down'); });
    propagate.mockRejectedValueOnce(new Error('voucher timeout'));
    expect((await refreshJobAgreements()).filled).toBe(1);
    expect(log).toHaveBeenCalledWith('[agreement] job update notification failed:', 'socket down');
    expect(log).toHaveBeenCalledWith('[agreement] voucher propagation failed:', 'voucher timeout');
  } finally { log.mockRestore(); }
});
