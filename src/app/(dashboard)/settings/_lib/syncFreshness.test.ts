import { describe, expect, it } from 'vitest';
import { STALE_AFTER_MS, SYNC_SOURCE_JOB, syncFreshness } from './syncFreshness';

const NOW = new Date('2026-10-11T12:00:00+08:00').getTime();
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const HOUR = 3_600_000;

describe('syncFreshness', () => {
  it('is ok (green) when the last OK sync is under 24h old', () => {
    const f = syncFreshness({ lastStatus: 'OK', lastSyncedAt: ago(23 * HOUR), jobEnabled: true, now: NOW });
    expect(f.tone).toBe('success');
    expect(f.label).toBe('OK');
    expect(f.stale).toBe(false);
  });

  it('turns amber at exactly 24h', () => {
    const f = syncFreshness({ lastStatus: 'OK', lastSyncedAt: ago(STALE_AFTER_MS), jobEnabled: true, now: NOW });
    expect(f.tone).toBe('warning');
    expect(f.label).toBe('Stale');
    expect(f.stale).toBe(true);
  });

  it('is amber, not green, for an OK sync 59 days ago', () => {
    const f = syncFreshness({ lastStatus: 'OK', lastSyncedAt: ago(59 * 24 * HOUR), jobEnabled: true, now: NOW });
    expect(f.tone).toBe('warning');
    expect(f.reason).toMatch(/59 days/);
  });

  it('is amber when the scheduled job is disabled, even if fresh', () => {
    const f = syncFreshness({ lastStatus: 'OK', lastSyncedAt: ago(HOUR), jobEnabled: false, now: NOW });
    expect(f.tone).toBe('warning');
    expect(f.jobDisabled).toBe(true);
    expect(f.reason).toMatch(/disabled/i);
  });

  it('is red when the job is disabled and the data is stale', () => {
    const f = syncFreshness({ lastStatus: 'OK', lastSyncedAt: ago(59 * 24 * HOUR), jobEnabled: false, now: NOW });
    expect(f.tone).toBe('danger');
    expect(f.label).toBe('Stale');
  });

  it('is red on a failed last run', () => {
    const f = syncFreshness({ lastStatus: 'ERROR', lastSyncedAt: ago(HOUR), jobEnabled: true, now: NOW });
    expect(f.tone).toBe('danger');
    expect(f.label).toBe('Error');
  });

  it('is amber when the source never synced', () => {
    const f = syncFreshness({ lastStatus: null, lastSyncedAt: null, jobEnabled: true, now: NOW });
    expect(f.tone).toBe('warning');
    expect(f.label).toBe('Never synced');
  });

  it('ignores the job state when no scheduled job is linked', () => {
    const f = syncFreshness({ lastStatus: 'OK', lastSyncedAt: ago(HOUR), jobEnabled: undefined, now: NOW });
    expect(f.tone).toBe('success');
    expect(f.jobDisabled).toBe(false);
  });

  it('treats SKIPPED like OK for freshness', () => {
    const f = syncFreshness({ lastStatus: 'SKIPPED', lastSyncedAt: ago(30 * HOUR), jobEnabled: true, now: NOW });
    expect(f.tone).toBe('warning');
  });
});

describe('SYNC_SOURCE_JOB', () => {
  it('links the Maximo work-order sources to their cron jobs', () => {
    expect(SYNC_SOURCE_JOB['maximo-wo-sync']).toBe('maximo_wo_sync');
    expect(SYNC_SOURCE_JOB['maximo-wo-status']).toBe('maximo_wo_status');
  });
});
