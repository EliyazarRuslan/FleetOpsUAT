import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
import { POST } from '../agreement-refresh/route';
const m = vi.hoisted(() => ({ auth:vi.fn(), rate:vi.fn(), lookup:vi.fn(), refresh:vi.fn(), canEdit:vi.fn() }));
vi.mock('@/server/fieldPermissions', () => ({canEditField:m.canEdit}));
vi.mock('@/server/accessControl', () => ({requireModuleView:m.auth}));
vi.mock('@/lib/rate-limit', () => ({checkRateLimit:m.rate}));
vi.mock('@/server/maximo/agreementLookup', () => ({lookupAgreementByPlate:m.lookup}));
vi.mock('@/server/detailing/agreementRefresh', () => ({refreshJobAgreements:m.refresh}));
const get = (q:string) => GET(new NextRequest('http://localhost/?'+q));
const post = (body:unknown) => POST(new NextRequest('http://localhost/',{method:'POST',body:JSON.stringify(body)}));
beforeEach(() => {
  vi.resetAllMocks();
  m.auth.mockResolvedValue({userId:12, roles:['cce']});
  m.canEdit.mockResolvedValue(true);
  m.rate.mockResolvedValue({allowed:true});
});
it('limits fresh lookups and returns only public fields', async () => {
  m.lookup.mockResolvedValue({kind:'found',agreementNo:'N',status:'OPEN',live:true,secret:'x'});
  const r = await get('plate=S1&fresh=1');
  expect(m.auth).toHaveBeenCalledWith(expect.anything(),'detailing');
  expect(m.rate).toHaveBeenCalledWith(expect.stringContaining('12'),{max:15,windowMs:60000});
  expect(r.headers.get('cache-control')).toBe('private, no-store');
  expect((await r.json()).data).toEqual({kind:'found',agreementNo:'N',status:'OPEN',statusLabel:'Open',live:true});
});
it('validates requests and rate limits both routes', async () => {
  expect((await get('plate=S1&extra=x')).status).toBe(400);
  expect((await post({id:'j',extra:'x'})).status).toBe(400);
  expect((await get('fresh=2')).status).toBe(400);
  expect((await post({id:''})).status).toBe(400);
  m.rate.mockResolvedValue({allowed:false});
  expect((await get('plate=S1')).status).toBe(429);
  expect((await post({id:'j'})).status).toBe(429);
  expect(m.refresh).not.toHaveBeenCalled();
});
it('refreshes a single job with labels and handles missing jobs', async () => {
  m.refresh.mockResolvedValueOnce({jobs:[]}).mockResolvedValueOnce({jobs:[{agreementStatus:'ACTIVE',maximo:{kind:'none'}}]});
  expect((await post({id:'j'})).status).toBe(404);
  expect((await (await post({id:'j',fresh:true})).json()).data.agreementStatusLabel).toBe('Active');
  expect(m.canEdit).toHaveBeenLastCalledWith(expect.anything(),'detailing','agreementNo');
  expect(m.refresh).toHaveBeenLastCalledWith({jobIds:['j'],fresh:true,fill:true,actor:expect.objectContaining({userId:12})});
});
it('lets a viewer refresh the status but never fill a blank agreement', async () => {
  m.canEdit.mockResolvedValue(false);
  m.refresh.mockResolvedValue({jobs:[{agreementStatus:'ACTIVE',maximo:{kind:'none'}}]});
  expect((await post({id:'j'})).status).toBe(200);
  expect(m.refresh).toHaveBeenLastCalledWith(expect.objectContaining({fill:false}));
});
it('redacts unexpected errors', async () => {
  m.lookup.mockRejectedValue(new Error('private'));
  expect(await (await get('plate=S1')).text()).not.toContain('private');
});

it('stops at module authorization before looking up or refreshing a job', async () => {
  const { AuthError } = await import('@/lib/auth');
  m.auth.mockRejectedValue(new AuthError('Access denied', 403));
  expect((await get('plate=S1')).status).toBe(403);
  expect((await post({ id: 'j' })).status).toBe(403);
  expect(m.lookup).not.toHaveBeenCalled();
  expect(m.refresh).not.toHaveBeenCalled();
});

const ready = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/server/detailing/agreementColumns', () => ({ agreementColumnsReady: ready }));

it('returns empty fields without refreshing before migration', async () => {
  ready.mockResolvedValueOnce(false);
  expect((await (await post({ id: 'j' })).json()).data).toMatchObject({
    agreementNo: null, agreementSource: null, agreementStatus: null, agreementCheckedAt: null,
    maximo: { kind: 'unavailable', reason: 'unconfigured' },
  });
  expect(m.refresh).not.toHaveBeenCalled();
});

it('offers no number to fill in before migration', async () => {
  ready.mockResolvedValueOnce(false);
  expect((await (await get('plate=S1')).json()).data).toEqual({ kind: 'unavailable', reason: 'unconfigured' });
  expect(m.lookup).not.toHaveBeenCalled();
});
