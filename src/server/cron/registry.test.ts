import { describe, expect, it } from 'vitest';
import { CRON_JOBS } from './registry';

describe('maximo cron entries', () => {
  const byKey = (key: string) => CRON_JOBS.find((j) => j.key === key);
  it.each([
    ['maximo_wo_sync', 'MAXIMO_WO_SYNC_CRON', '* * * * *'],
    ['maximo_wo_status', 'MAXIMO_WO_STATUS_CRON', '*/5 * * * *'],
    ['maximo_reconcile', 'MAXIMO_RECONCILE_CRON', '0 8-18 * * 1-6'],
  ])('%s is registered', (key, envVar, schedule) => {
    const job = byKey(key);
    expect(job).toBeDefined();
    expect(job?.envVar).toBe(envVar);
    expect(job?.tzEnvVar).toBe(`${envVar}_TZ`);
    expect(job?.defaultSchedule).toBe(schedule);
    expect(job?.label.length).toBeGreaterThan(0);
    expect(job?.description.endsWith('Runs only while Maximo sync is switched on.')).toBe(true);
  });

  it('limousine_mx_invoice is registered, every minute', () => {
    const job = byKey('limousine_mx_invoice');
    expect(job?.envVar).toBe('LIMOUSINE_MX_INVOICE_CRON');
    expect(job?.tzEnvVar).toBe('LIMOUSINE_MX_INVOICE_CRON_TZ');
    expect(job?.defaultSchedule).toBe('* * * * *');
    expect(job?.label.length).toBeGreaterThan(0);
  });

  it('refreshes agreements every ten minutes by default', () => {
    expect(byKey('agreement-refresh')).toMatchObject({
      label: 'Agreement status from Maximo', defaultSchedule: '*/10 * * * *', envVar: 'AGREEMENT_REFRESH_CRON',
    });
  });

  it('keys stay unique', () => {
    expect(new Set(CRON_JOBS.map((j) => j.key)).size).toBe(CRON_JOBS.length);
  });
});
