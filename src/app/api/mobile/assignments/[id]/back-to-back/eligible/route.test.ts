import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { DetailingCard, MobileWorkshopPair } from '@/lib/mobile/types';
import { backToBackScope, BACK_TO_BACK_REFUSAL_MESSAGES } from '@/lib/backToBack/scope';
import { BACK_TO_BACK_EMPTY_LIST } from '@/lib/backToBack/copy';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  getReadPool: vi.fn(),
  hasBackToBackTable: vi.fn(),
  callerJobAccess: vi.fn(),
  loadCard: vi.fn(),
  eligibleBackToBackVehicles: vi.fn(),
}));

vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/backToBack/schema', () => ({ hasBackToBackTable: m.hasBackToBackTable }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: m.callerJobAccess }));
vi.mock('@/server/backToBack/eligibility', () => ({ eligibleBackToBackVehicles: m.eligibleBackToBackVehicles }));
// The real scope rule runs over a test card: the API enforces the same rule the phone hides the action with.
vi.mock('@/server/backToBack/jobScope', () => ({
  backToBackScopeForJob: vi.fn(async () => {
    const card = (await m.loadCard()) as DetailingCard | null;
    return card ? { found: true, card, scope: backToBackScope(card, { hasOpenBackToBack: false }) } : { found: false };
  }),
}));

import { GET } from './route';
import { backToBackScopeForJob } from '@/server/backToBack/jobScope';

const params = Promise.resolve({ id: 'job-1' });
const req = () => new NextRequest('http://localhost/api/mobile/assignments/job-1/back-to-back/eligible');
const USER = { id: 'mu-1', email: 'ravi@x.com', fullName: 'Ravi Kumar', role: 'ccr' };

const pair = (over: Partial<MobileWorkshopPair> = {}): MobileWorkshopPair =>
  ({
    workshop: 'Borneo Motors', scope: 'Returning of Vehicle', seq: 2, ccr: 'Ravi Kumar', completed: false,
    unsuccessful: false, mine: true, started: true, collected: true, returned: false, delivered: false,
    replacementKept: false, photos: [],
    ...over,
  }) as MobileWorkshopPair;

const card = (over: Partial<DetailingCard> = {}): DetailingCard =>
  ({
    id: 'job-1', vehicleNumber: 'SNB1234A', detailNo: 'CRSVC00042', timeSlot: '09:00-11:00',
    status: 'READY_RETURN', replacementVehicle: 'SKA5678B', replacementDecision: 'NEEDED',
    replacementReturnDone: false, replacementKeptThisVisit: false, isOpenRental: false,
    company: 'Acme Pte Ltd', jobScope: 'Servicing',
    workshopPairs: [pair({ scope: 'Servicing', seq: 1, completed: true }), pair()],
    ...over,
  }) as DetailingCard;

const VEHICLES = [{ plate: 'SKC9012C', model: 'Toyota Hiace', agreementNo: 'AG-1' }];

beforeEach(() => {
  vi.clearAllMocks();
  m.getMobileUserFromRequest.mockResolvedValue(USER);
  m.getReadPool.mockResolvedValue({ pool: true });
  m.hasBackToBackTable.mockResolvedValue(true);
  m.callerJobAccess.mockResolvedValue('OK');
  m.loadCard.mockResolvedValue(card());
  m.eligibleBackToBackVehicles.mockResolvedValue({
    customerCode: 'C001', company: 'Acme Pte Ltd', source: 'agreements', vehicles: VEHICLES,
  });
});

describe('GET /api/mobile/assignments/[id]/back-to-back/eligible', () => {
  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await GET(req(), { params })).status).toBe(401);
    expect(m.eligibleBackToBackVehicles).not.toHaveBeenCalled();
  });

  it('503 BACK_TO_BACK_NOT_SET_UP when the table is missing', async () => {
    m.hasBackToBackTable.mockResolvedValue(false);
    const res = await GET(req(), { params });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, code: 'BACK_TO_BACK_NOT_SET_UP' });
    expect(m.callerJobAccess).not.toHaveBeenCalled();
    expect(m.eligibleBackToBackVehicles).not.toHaveBeenCalled();
  });

  it.each(['NOT_FOUND', 'NOT_ASSIGNED'])('404 when the job is %s for the caller', async (access) => {
    m.callerJobAccess.mockResolvedValue(access);
    expect((await GET(req(), { params })).status).toBe(404);
    expect(m.callerJobAccess).toHaveBeenCalledWith({ pool: true }, 'job-1', USER);
    expect(m.eligibleBackToBackVehicles).not.toHaveBeenCalled();
  });

  it('404 when the card cannot be loaded', async () => {
    m.loadCard.mockResolvedValue(null);
    expect((await GET(req(), { params })).status).toBe(404);
  });

  it('lists the eligible vehicles with no empty message', async () => {
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { vehicles: VEHICLES, emptyMessage: null, company: 'Acme Pte Ltd' } });
    expect(m.eligibleBackToBackVehicles).toHaveBeenCalledWith('job-1');
    expect(backToBackScopeForJob).toHaveBeenCalledWith('job-1', { email: 'ravi@x.com', fullName: 'Ravi Kumar' });
  });

  it('acceptance 3: no other vehicle → empty list with the exact message', async () => {
    m.eligibleBackToBackVehicles.mockResolvedValue({ customerCode: 'C001', company: 'Acme', source: 'agreements', vehicles: [] });
    const res = await GET(req(), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true, data: { vehicles: [], emptyMessage: BACK_TO_BACK_EMPTY_LIST, company: 'Acme Pte Ltd' },
    });
  });

  // M3: the phone's confirm sentence names the company the confirm will store
  // (resolveBackToBackCompany: job company → customer name → customer code).
  it.each([
    ['the job’s company', 'Acme Pte Ltd', 'Acme Holdings', 'C001', 'Acme Pte Ltd'],
    ['the customer name when the job has none', '', 'Acme Holdings', 'C001', 'Acme Holdings'],
    ['the customer code when nothing else', null, '', 'C001', 'C001'],
    ['“Unknown customer” as a last resort', null, '', null, 'Unknown customer'],
  ])('returns the company the confirm will store: %s', async (_l, jobCompany, eligibleCompany, code, expected) => {
    m.loadCard.mockResolvedValue(card({ company: jobCompany as string | null }));
    m.eligibleBackToBackVehicles.mockResolvedValue({ customerCode: code, company: eligibleCompany, source: 'agreements', vehicles: VEHICLES });
    const res = await GET(req(), { params });
    expect((await res.json()).data.company).toBe(expected);
  });

  it('refuses a non-return visit (409, scope code + message) without listing', async () => {
    m.loadCard.mockResolvedValue(card({ workshopPairs: [pair({ scope: 'Servicing' })] }));
    const res = await GET(req(), { params });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, code: 'NOT_RETURN_VISIT', error: BACK_TO_BACK_REFUSAL_MESSAGES.NOT_RETURN_VISIT,
    });
    expect(m.eligibleBackToBackVehicles).not.toHaveBeenCalled();
  });

  it('refuses a rental job (403)', async () => {
    m.loadCard.mockResolvedValue(card({ isOpenRental: true }));
    const res = await GET(req(), { params });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ success: false, code: 'RENTAL_JOB' });
    expect(m.eligibleBackToBackVehicles).not.toHaveBeenCalled();
  });

  it('refuses a job that is not Ready To Return (409)', async () => {
    m.loadCard.mockResolvedValue(card({ status: 'WORKSHOP' }));
    const res = await GET(req(), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('NOT_READY_RETURN');
  });

  it('400 on an over-long job id', async () => {
    const res = await GET(req(), { params: Promise.resolve({ id: 'x'.repeat(101) }) });
    expect(res.status).toBe(400);
  });

  it('500 and logs on a failure', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.eligibleBackToBackVehicles.mockRejectedValue(new Error('boom'));
    expect((await GET(req(), { params })).status).toBe(500);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
