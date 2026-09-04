import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RosterCrewMember, RosterSlotsToday } from '@/lib/breakdownRoster/types';

const m = vi.hoisted(() => ({
  slotsForDate: vi.fn(),
  query: vi.fn(),
}));

vi.mock('@/server/breakdownRoster/slots', () => ({ slotsForDate: m.slotsForDate }));
vi.mock('@/lib/db', () => {
  const request = () => ({ input: () => ({ input: () => ({ query: m.query }), query: m.query }), query: m.query });
  const pool = { request };
  return {
    getPool: async () => pool,
    getReadPool: async () => pool,
    sql: { Date: 'Date', NVarChar: () => 'NVarChar', Int: 'Int' },
  };
});

import {
  getWeekLead,
  isNominatedLead,
  leadFromRoster,
  mondayOfIso,
  resolveLeadAccess,
  resolveLeadFromRoster,
  slotOfCaller,
  weekStartSg,
  type SrtWeekLead,
} from './srtWeekLead';

const crew = (userId: string, name: string, email: string | null = `${userId}@example.com`): RosterCrewMember => ({
  userId,
  name,
  email,
  active: true,
});

const rosterDay = (over: Partial<RosterSlotsToday> = {}): RosterSlotsToday => ({
  date: '2026-09-04',
  dutyWeekStart: '2026-09-02',
  main: crew('mu_yong', 'Yong'),
  standby2: crew('mu_ken', 'Ken'),
  standby3: crew('mu_farhan', 'Farhan'),
  ...over,
});

const lead = (over: Partial<SrtWeekLead> = {}): SrtWeekLead => ({
  weekStart: '2026-08-31',
  mobileUserId: 'mu_lead',
  webUserId: 15,
  name: 'Ken',
  email: 'ken@example.com',
  assignedBy: 'cce@example.com',
  ...over,
});

/** Manual-table row as mssql returns it. */
const manualRow = {
  week_start: new Date('2026-08-31T00:00:00Z'),
  mobile_user_id: 'mu_manual',
  web_user_id: 7,
  name: 'Manual Nominee',
  email: 'manual@example.com',
  assigned_by: 'cce@example.com',
};

beforeEach(() => {
  vi.clearAllMocks();
  // ensureTable() DDL + SELECT share one query mock; default = no manual row.
  m.query.mockResolvedValue({ recordset: [] });
});

describe('weekStartSg / mondayOfIso', () => {
  it('returns the Monday of a mid-week SGT date', () => {
    // 2026-08-19 12:00 SGT (Wednesday)
    expect(weekStartSg(new Date('2026-08-19T04:00:00Z'))).toBe('2026-08-17');
  });

  it('returns the same day on a Monday', () => {
    expect(weekStartSg(new Date('2026-08-17T01:00:00Z'))).toBe('2026-08-17');
  });

  it('keeps Sunday inside the running week (Monday-start)', () => {
    expect(weekStartSg(new Date('2026-08-23T04:00:00Z'))).toBe('2026-08-17');
  });

  it('rolls over at SGT midnight, not UTC midnight', () => {
    // 2026-08-23 17:00 UTC = 2026-08-24 01:00 SGT (Monday) → new week
    expect(weekStartSg(new Date('2026-08-23T17:00:00Z'))).toBe('2026-08-24');
  });

  it('mondayOfIso works on a plain date string', () => {
    expect(mondayOfIso('2026-09-04')).toBe('2026-08-31');
    expect(mondayOfIso('2026-09-06')).toBe('2026-08-31');
  });
});

describe('isNominatedLead', () => {
  it('matches the nominated mobile user id', () => {
    expect(isNominatedLead(lead(), { id: 'mu_lead', email: 'other@example.com' })).toBe(true);
  });

  it('matches the nominated email case-insensitively', () => {
    expect(isNominatedLead(lead(), { id: 'someone-else', email: 'Ken@Example.com' })).toBe(true);
  });

  it('does not match a different crew login', () => {
    expect(isNominatedLead(lead(), { id: 'mu_team', email: 'gbcrgoldbell@gmail.com' })).toBe(false);
  });
});

describe('leadFromRoster', () => {
  it('shapes the Main slot as a roster-assigned lead on the duty week', () => {
    expect(leadFromRoster(rosterDay())).toEqual({
      weekStart: '2026-09-02',
      mobileUserId: 'mu_yong',
      webUserId: null,
      name: 'Yong',
      email: 'mu_yong@example.com',
      assignedBy: 'roster',
    });
  });

  it('returns null when the day has no Main', () => {
    expect(leadFromRoster(rosterDay({ main: null }))).toBeNull();
  });
});

describe('slotOfCaller', () => {
  it('finds the caller by mobile id or email', () => {
    expect(slotOfCaller(rosterDay(), { id: 'mu_yong', email: 'x@example.com' })).toBe(1);
    expect(slotOfCaller(rosterDay(), { id: 'other', email: 'MU_KEN@example.com' })).toBe(2);
    expect(slotOfCaller(rosterDay(), { id: 'mu_farhan', email: '' })).toBe(3);
  });

  it('returns null for a non-rostered caller or no roster', () => {
    expect(slotOfCaller(rosterDay(), { id: 'mu_other', email: 'other@example.com' })).toBeNull();
    expect(slotOfCaller(null, { id: 'mu_yong', email: '' })).toBeNull();
  });
});

describe('resolveLeadFromRoster / getWeekLead', () => {
  it('prefers the roster Main and never touches the manual table', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay());
    const result = await getWeekLead('2026-09-04');
    expect(result?.mobileUserId).toBe('mu_yong');
    expect(result?.assignedBy).toBe('roster');
    expect(m.slotsForDate).toHaveBeenCalledWith('2026-09-04');
    expect(m.query).not.toHaveBeenCalled();
  });

  it('falls back to the manual nomination for the Monday-start week when there is no roster Main', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay({ main: null }));
    m.query.mockResolvedValue({ recordset: [manualRow] });
    const result = await getWeekLead('2026-09-04');
    expect(result).toEqual({
      weekStart: '2026-08-31',
      mobileUserId: 'mu_manual',
      webUserId: 7,
      name: 'Manual Nominee',
      email: 'manual@example.com',
      assignedBy: 'cce@example.com',
    });
  });

  it('returns null when neither the roster nor the manual table has a lead', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay({ main: null, standby2: null, standby3: null }));
    expect(await getWeekLead('2026-09-04')).toBeNull();
  });

  it('degrades to the manual path (logged) when the roster lookup throws', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.slotsForDate.mockRejectedValue(new Error('Invalid object name fc_breakdown_roster_days'));
    m.query.mockResolvedValue({ recordset: [manualRow] });
    expect(await resolveLeadFromRoster('2026-09-04')).toBeNull();
    const result = await getWeekLead('2026-09-04');
    expect(result?.mobileUserId).toBe('mu_manual');
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('resolveLeadAccess', () => {
  it('grants dispatch to the roster Main and reports slots + own slot', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay());
    const access = await resolveLeadAccess({ id: 'mu_yong', email: 'yong@example.com' });
    expect(access.isMe).toBe(true);
    expect(access.canDispatch).toBe(true);
    expect(access.source).toBe('roster');
    expect(access.mySlot).toBe(1);
    expect(access.dutyWeekStart).toBe('2026-09-02');
    expect(access.slots).toEqual({
      main: { userId: 'mu_yong', name: 'Yong' },
      standby2: { userId: 'mu_ken', name: 'Ken' },
      standby3: { userId: 'mu_farhan', name: 'Farhan' },
    });
  });

  it('denies dispatch to a standby even if that standby holds a stale manual nomination', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay());
    m.query.mockResolvedValue({ recordset: [{ ...manualRow, mobile_user_id: 'mu_ken' }] });
    const access = await resolveLeadAccess({ id: 'mu_ken', email: 'ken@example.com' });
    expect(access.isMe).toBe(false);
    expect(access.canDispatch).toBe(false);
    expect(access.mySlot).toBe(2);
    expect(access.lead?.mobileUserId).toBe('mu_yong');
  });

  it('uses the manual nominee when the roster has no Main today', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay({ main: null }));
    m.query.mockResolvedValue({ recordset: [manualRow] });
    const access = await resolveLeadAccess({ id: 'mu_manual', email: 'manual@example.com' });
    expect(access.isMe).toBe(true);
    expect(access.source).toBe('manual');
    expect(access.mySlot).toBeNull();
    expect(access.slots.main).toBeNull();
    expect(access.slots.standby2).toEqual({ userId: 'mu_ken', name: 'Ken' });
  });

  it('reports no lead and empty slots when nothing is set', async () => {
    m.slotsForDate.mockResolvedValue(rosterDay({ main: null, standby2: null, standby3: null }));
    const access = await resolveLeadAccess({ id: 'mu_any', email: 'any@example.com' });
    expect(access.lead).toBeNull();
    expect(access.source).toBeNull();
    expect(access.canDispatch).toBe(false);
    expect(access.slots).toEqual({ main: null, standby2: null, standby3: null });
  });
});
