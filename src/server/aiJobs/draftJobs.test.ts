import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@/types/auth';

type Rows = Record<string, unknown>[];

const m = vi.hoisted(() => {
  const db = {
    fleet: [] as Record<string, unknown>[],
    jobTypes: [] as Record<string, unknown>[],
    workshops: [] as Record<string, unknown>[],
    openJobs: [] as Record<string, unknown>[],
    waitlist: [] as Record<string, unknown>[],
    slotCounts: [] as Record<string, unknown>[],
  };
  const query = vi.fn(async (text: string) => {
    if (/FROM fc_fleet_listing/i.test(text)) return { recordset: db.fleet };
    if (/FROM fc_job_types/i.test(text)) return { recordset: db.jobTypes };
    if (/FROM fc_workshops/i.test(text)) return { recordset: db.workshops };
    if (/GROUP BY/i.test(text)) return { recordset: db.slotCounts };
    if (/time_slot = 'WAITLIST'/i.test(text)) return { recordset: db.waitlist };
    if (/FROM fc_detailing_jobs/i.test(text)) return { recordset: db.openJobs };
    throw new Error(`unexpected query: ${text}`);
  });
  const request = vi.fn(() => {
    const ctx: { input: ReturnType<typeof vi.fn>; query: typeof query } = { input: vi.fn(() => ctx), query };
    return ctx;
  });
  return {
    db,
    query,
    getReadPool: vi.fn(async () => ({ request })),
    getPool: vi.fn(async () => {
      throw new Error('draft must never use the write pool');
    }),
    canCreateInModule: vi.fn(async () => true),
    accidentSasEnabled: vi.fn(() => true),
    vehicleAccidentHold: vi.fn(async (plate: string) => ({ level: 'NONE', plate })),
    preOpenStatus: vi.fn(async () => null as unknown),
    getEffectiveSlotLimits: vi.fn(async () => ({}) as Record<string, number>),
    isPastCutoff: vi.fn(() => false),
  };
});

vi.mock('@/lib/db', () => ({
  getReadPool: m.getReadPool,
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar' },
}));
vi.mock('@/server/fieldPermissions', () => ({ canCreateInModule: m.canCreateInModule }));
vi.mock('@/lib/accidents/flag', () => ({ accidentSasEnabled: m.accidentSasEnabled }));
vi.mock('@/server/accidents/bookingHold', () => ({ vehicleAccidentHold: m.vehicleAccidentHold }));
vi.mock('@/server/preopen/guard', () => ({ preOpenStatus: m.preOpenStatus }));
vi.mock('@/server/detailing/slotCapacity', () => ({ getEffectiveSlotLimits: m.getEffectiveSlotLimits }));
vi.mock('@/server/detailing/slotCutoff', () => ({ isPastCutoff: m.isPastCutoff }));
vi.mock('@/lib/sgTime', () => ({ todaySg: () => '2026-12-08' }));

import { draftJobs } from './draftJobs';
import type { JobDraftResult, JobDraftRow } from '@/lib/aiJobs/draftRules';

const user = { userId: 7, email: 'cce@example.com', role: 'cce', branchId: null } as AuthUser;
const DATE = '2026-12-09';

function fleetRow(plate: string, over: Record<string, unknown> = {}) {
  return { vehicle_no: plate, model: 'Toyota Corolla', customer_name: 'ACME PTE LTD', cce_customer: 'Mary Tan', workshop: 'AMK', ...over };
}

async function one(input: Record<string, unknown>): Promise<JobDraftRow> {
  const r = await draftJobs(user, { rows: [{ plate: 'SNR995T', date: DATE, replacement: 'no', scope: 'Servicing', ...input }] });
  if ('error' in r) throw new Error(r.error);
  return r.rows[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  m.db.fleet = [fleetRow('SNR995T'), fleetRow('GBN3713J')] as Rows;
  m.db.jobTypes = [
    { label: 'Servicing', category: 'DETAILING' },
    { label: 'Returning of Vehicle', category: 'DETAILING' },
    { label: 'Open Rental', category: 'DETAILING' },
    { label: 'Towing', category: 'RECOVERY' },
  ];
  m.db.workshops = [{ label: 'Ang Mo Kio' }];
  m.db.openJobs = [];
  m.db.waitlist = [];
  m.db.slotCounts = [];
  m.canCreateInModule.mockResolvedValue(true);
  m.accidentSasEnabled.mockReturnValue(true);
  m.vehicleAccidentHold.mockImplementation(async (plate: string) => ({ level: 'NONE', plate }));
  m.preOpenStatus.mockResolvedValue(null);
  m.getEffectiveSlotLimits.mockResolvedValue({});
  m.isPastCutoff.mockReturnValue(false);
});

describe('draftJobs — access and input', () => {
  it('refuses a user without create permission', async () => {
    m.canCreateInModule.mockResolvedValue(false);
    expect(await draftJobs(user, { rows: [{ plate: 'SNR995T', date: DATE }] })).toEqual({
      error: 'You do not have permission to create Command Center jobs.',
    });
  });

  it('rejects 21 rows and malformed input', async () => {
    const rows = Array.from({ length: 21 }, () => ({ plate: 'SNR995T', date: DATE }));
    expect(await draftJobs(user, { rows })).toEqual({ error: 'Up to 20 jobs per message' });
    expect(await draftJobs(user, { nope: true })).toHaveProperty('error');
  });

  it('normalises the plate', async () => {
    expect((await one({ plate: ' snr 995t ' })).vehicleNumber).toBe('SNR995T');
  });

  it('uses the read pool only', async () => {
    await one({});
    expect(m.getPool).not.toHaveBeenCalled();
    expect(m.getReadPool).toHaveBeenCalled();
  });
});

describe('draftJobs — autofill', () => {
  it('fills model, company and Job PIC but never the workshop', async () => {
    const row = await one({});
    expect(row).toMatchObject({ vehicleModel: 'Toyota Corolla', company: 'ACME PTE LTD', jobPic: 'Mary Tan', workshop: '' });
  });

  it('leaves company blank for an IDLE vehicle', async () => {
    m.db.fleet = [fleetRow('SNR995T', { customer_name: 'IDLE' })];
    expect((await one({})).company).toBe('');
  });

  it('does not take the fleet CCE as Job PIC on the Breakdown lane', async () => {
    expect((await one({ lane: 'breakdown', scope: 'Towing' })).jobPic).toBe('');
  });
});

describe('draftJobs — time and slot', () => {
  it('9am fills Job Time 09:00, slot 09:30 and the Early Job tag', async () => {
    expect(await one({ time: '09:00' })).toMatchObject({ jobTime: '09:00', timeSlot: '0930', earlyJob: true, status: 'ready' });
  });

  it('13:30 goes to the 13:30 slot without the tag', async () => {
    expect(await one({ time: '13:30' })).toMatchObject({ jobTime: '13:30', timeSlot: '1330', earlyJob: false });
  });

  it('a time off the half-hour list asks for Job time', async () => {
    const row = await one({ time: '09:15' });
    expect(row.status).toBe('needs');
    expect(row.missing).toContain('Job time');
    expect(row.jobTime).toBe('');
  });

  it('no time defaults to 09:30 with no Job Time', async () => {
    expect(await one({})).toMatchObject({ timeSlot: '0930', jobTime: '', earlyJob: false });
  });

  it('a named lane wins over the time band', async () => {
    expect(await one({ lane: 'wait list', time: '09:00' })).toMatchObject({ timeSlot: 'WAITLIST', jobTime: '09:00' });
  });
});

describe('draftJobs — required fields and lists', () => {
  it('missing replacement → needs Replacement vehicle', async () => {
    const row = await one({ replacement: undefined });
    expect(row.status).toBe('needs');
    expect(row.missing).toEqual(['Replacement vehicle']);
  });

  it('replacement yes → NEEDED', async () => {
    expect((await one({ replacement: 'yes' })).replacementDecision).toBe('NEEDED');
  });

  it('matches scope and workshop to the configured lists', async () => {
    const row = await one({ scope: 'returning of vehicle', workshop: 'ang mo kio' });
    expect(row).toMatchObject({ scope: 'Returning of Vehicle', workshop: 'Ang Mo Kio', status: 'ready' });
  });

  it('unmatched scope → needs Job scope', async () => {
    const row = await one({ scope: 'oil change' });
    expect(row.status).toBe('needs');
    expect(row.missing).toContain('Job scope');
    expect(row.scope).toBe('');
  });

  it('Breakdown lane matches recovery job types', async () => {
    expect(await one({ lane: 'breakdown', scope: 'towing' })).toMatchObject({ timeSlot: 'BREAKDOWN', scope: 'Towing' });
  });

  it('a bad date → needs Date', async () => {
    const row = await one({ date: 'tomorrow' });
    expect(row.missing).toContain('Date');
  });
});

describe('draftJobs — pre-checks', () => {
  it('unknown plate → blocked', async () => {
    const row = await one({ plate: 'ZZZ1Z' });
    expect(row.status).toBe('blocked');
    expect(row.notes.join(' ')).toMatch(/not in the fleet/i);
  });

  it('open job same plate and date → blocked', async () => {
    m.db.openJobs = [{ plate: 'SNR995T', d: DATE, time_slot: '1330' }];
    const row = await one({});
    expect(row.status).toBe('blocked');
    expect(row.notes.join(' ')).toMatch(/already has a job/i);
  });

  it('Wait List row with an open job → warn, tickable', async () => {
    m.db.openJobs = [{ plate: 'SNR995T', d: DATE, time_slot: '1330' }];
    expect((await one({ lane: 'wait list' })).status).toBe('warn');
  });

  it('same plate and date twice in one message → second row blocked', async () => {
    const r = (await draftJobs(user, {
      rows: [
        { plate: 'SNR995T', date: DATE, replacement: 'no', scope: 'Servicing' },
        { plate: 'SNR995T', date: DATE, replacement: 'no', scope: 'Servicing', time: '13:30' },
      ],
    })) as JobDraftResult;
    expect(r.rows.map((x) => x.status)).toEqual(['ready', 'blocked']);
  });

  it('accident BLOCK on a dispatched plate → override', async () => {
    m.vehicleAccidentHold.mockResolvedValue({ level: 'BLOCK', plate: 'SNR995T' });
    expect((await one({ lane: 'OPEN_RENTAL', scope: 'Open Rental' })).status).toBe('override');
  });

  it('accident hold is not checked when the lane hands nothing out', async () => {
    m.vehicleAccidentHold.mockResolvedValue({ level: 'BLOCK', plate: 'SNR995T' });
    expect((await one({})).status).toBe('ready');
  });

  it('pre-open not clear in enforce mode → override; warn mode → not', async () => {
    m.preOpenStatus.mockResolvedValue({ kind: 'MISSING', mode: 'enforce', plate: 'SNR995T' });
    expect((await one({ lane: 'OPEN_RENTAL', scope: 'Open Rental' })).status).toBe('override');
    m.preOpenStatus.mockResolvedValue({ kind: 'MISSING', mode: 'warn', plate: 'SNR995T' });
    expect((await one({ lane: 'OPEN_RENTAL', scope: 'Open Rental' })).status).toBe('ready');
  });

  it('slot full or past cut-off → warn', async () => {
    m.getEffectiveSlotLimits.mockResolvedValue({ '0930': 2 });
    m.db.slotCounts = [{ d: DATE, time_slot: '0930', cnt: 2 }];
    const full = await one({});
    expect(full.status).toBe('warn');
    expect(full.notes.join(' ')).toMatch(/Wait List/);
    m.db.slotCounts = [];
    m.isPastCutoff.mockReturnValue(true);
    expect((await one({})).status).toBe('warn');
  });

  it('blocked wins over needs', async () => {
    expect((await one({ plate: 'ZZZ1Z', replacement: undefined })).status).toBe('blocked');
  });
});

describe('draftJobs — small fixes', () => {
  it('an unrecognised slot word asks for the time slot instead of defaulting to 09:30', async () => {
    const row = await one({ lane: 'evening' });
    expect(row.timeSlot).toBe('');
    expect(row.status).toBe('needs');
    expect(row.missing).toContain('Time slot');
    expect(row.notes.join(' ')).toMatch(/evening/);
  });

  it('a job-scope word passed as the lane is not a slot problem', async () => {
    expect(await one({ lane: 'Open Rental', scope: 'Open Rental' })).toMatchObject({ timeSlot: '0930', status: 'ready' });
  });

  it('warns when the plate is already on the Wait List', async () => {
    m.db.waitlist = [{ plate: 'SNR995T' }];
    const row = await one({ lane: 'wait list' });
    expect(row.status).toBe('warn');
    expect(row.notes.join(' ')).toMatch(/already on the Wait List/);
  });

  it('counts earlier rows of the same message against the slot limit', async () => {
    m.getEffectiveSlotLimits.mockResolvedValue({ '0930': 2 });
    m.db.slotCounts = [{ d: DATE, time_slot: '0930', cnt: 1 }];
    const r = (await draftJobs(user, {
      rows: [
        { plate: 'SNR995T', date: DATE, replacement: 'no', scope: 'Servicing' },
        { plate: 'GBN3713J', date: DATE, replacement: 'no', scope: 'Servicing' },
      ],
    })) as JobDraftResult;
    expect(r.rows.map((x) => x.status)).toEqual(['ready', 'warn']);
  });

  it('an impossible date asks for the date instead of failing the whole draft', async () => {
    const row = await one({ date: '2026-02-31' });
    expect(row.date).toBe('');
    expect(row.missing).toContain('Date');
  });

  it('a past date is a warning', async () => {
    const row = await one({ date: '2026-12-01' });
    expect(row.status).toBe('warn');
    expect(row.notes.join(' ')).toMatch(/in the past/);
  });
});
