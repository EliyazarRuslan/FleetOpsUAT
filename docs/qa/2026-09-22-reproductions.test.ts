/** Regression coverage for import data preservation and scheduler recovery.
 * All database access and cron scheduling are mocked. No live services are used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ local: vi.fn(), upstream: vi.fn(), schedule: vi.fn() }));
vi.mock('@/lib/db', () => ({ getPool: m.local }));
vi.mock('@/lib/maxdb', () => ({ getMaxPool: m.upstream }));
vi.mock('node-cron', () => ({ default: { validate: () => true, schedule: m.schedule } }));
import { runFleetListingImport } from '@/server/imports/fleetListingImport';
import { startCronScheduler } from '@/server/cron/manager';

function pool(query: (text: string, inputs: Record<string, unknown>) => unknown) {
  return { request() {
    const inputs: Record<string, unknown> = {};
    return {
      input(name: string, _type: unknown, value: unknown) { inputs[name] = value; return this; },
      query(text: string) { return query(text, inputs); },
    };
  } };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllEnvs(); });

describe('FleetOps QA regressions', () => {
  it('a failed full import is retried on the next run', async () => {
    let state: Record<string, unknown> | null = null;
    let fullReads = 0;
    m.local.mockResolvedValue(pool((text, inputs) => {
      if (text.includes('SELECT last_count')) return { recordset: state ? [state] : [] };
      state = { last_count: inputs.count, last_marker: inputs.marker, last_status: inputs.status };
      return { recordset: [] };
    }));
    m.upstream.mockResolvedValue(pool((text) => {
      if (text.includes('COUNT(*)')) return { recordset: [{ total: 1, marker: '2026-09-22T01:00:00' }] };
      fullReads++;
      throw new Error('simulated transient upstream timeout');
    }));
    expect((await runFleetListingImport()).status).toBe('ERROR');
    expect((await runFleetListingImport()).status).toBe('ERROR');
    expect(fullReads).toBe(2);
  });

  it('fleet sync never overwrites existing servicing dates with inspection dates', async () => {
    let writtenSql = "";
    m.local.mockResolvedValue(pool((text) => {
      if (text.includes('MERGE fc_fleet_listing')) writtenSql = text;
      return { recordset: [{ action: 'UPDATE' }] };
    }));
    m.upstream.mockResolvedValue(pool((text) => ({ recordset: text.includes('COUNT(*)')
      ? [{ total: 1, marker: '2026-09-22T01:00:00' }]
      : [{ gb_assetregistrationno: 'QA1234', gb_nextinspectdate: '2027-01-20' }] })));
    await runFleetListingImport({ force: true });
    const updateSql = writtenSql.split('WHEN NOT MATCHED')[0];
    expect(updateSql).not.toMatch(/last_servicing_date\s*=/);
    expect(updateSql).not.toMatch(/next_servicing_date\s*=/);
  });

  it('a settings read failure keeps a database-disabled job disabled', async () => {
    vi.useFakeTimers();
    vi.stubEnv('FLEET_LISTING_CRON', '');
    let fail = false;
    m.local.mockImplementation(async () => {
      if (fail) throw new Error('simulated database unavailable');
      return pool(() => ({ recordset: [{ job_key: 'fleet_listing', schedule: '0 2 * * *', timezone: 'Asia/Singapore', enabled: false }] }));
    });
    m.schedule.mockReturnValue({ destroy: vi.fn() });
    startCronScheduler({ fleet_listing: async () => {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(m.schedule).not.toHaveBeenCalled();
    fail = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(m.schedule).not.toHaveBeenCalled();
  });
});
