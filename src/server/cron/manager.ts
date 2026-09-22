import cron from 'node-cron';
import type { ScheduledTask } from 'node-cron';
import { getPool } from '@/lib/db';
import {
  CRON_JOBS,
  envCronConfig,
  isValidTimezone,
  type CronJobConfig,
} from './registry';

/**
 * DB-backed cron scheduler for server.ts.
 *
 * Loads each job's schedule from fc_cron_settings (admin-configurable via
 * Settings → Scheduled Jobs), falling back to env vars / built-in defaults
 * when a successful read has no row. Read failures retain current schedules.
 * Re-reads the table every SYNC_INTERVAL_MS
 * and live-reschedules any job whose schedule / timezone / enabled flag
 * changed — no server restart needed after an admin edit.
 */

const SYNC_INTERVAL_MS = 60_000;

interface ActiveJob {
  schedule: string;
  timezone: string;
  enabled: boolean;
  task: ScheduledTask | null;
}

interface DbCronRow {
  job_key: string;
  schedule: string;
  timezone: string;
  enabled: boolean;
}

export type CronRunners = Record<string, () => Promise<void>>;

let tableMissingWarned = false;

async function loadDbConfigs(): Promise<Map<string, CronJobConfig> | null> {
  const configs = new Map<string, CronJobConfig>();
  try {
    const pool = await getPool();
    const res = await pool
      .request()
      .query('SELECT job_key, schedule, timezone, enabled FROM fc_cron_settings');
    for (const row of res.recordset as DbCronRow[]) {
      configs.set(row.job_key, {
        schedule: row.schedule,
        timezone: row.timezone,
        enabled: Boolean(row.enabled),
        source: 'database',
      });
    }
    tableMissingWarned = false;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/fc_cron_settings/i.test(message) && /invalid object/i.test(message)) {
      if (!tableMissingWarned) {
        tableMissingWarned = true;
        console.warn(
          '[cron] fc_cron_settings missing — run scripts/add-cron-settings.ts. Keeping current schedules.',
        );
      }
    } else {
      console.error('[cron] failed to load fc_cron_settings — keeping current schedules:', err);
    }
    return null;
  }
  return configs;
}

export function startCronScheduler(runners: CronRunners): void {
  const active = new Map<string, ActiveJob>();

  function apply(key: string, cfg: CronJobConfig, run: () => Promise<void>): void {
    const current = active.get(key);
    if (
      current &&
      current.schedule === cfg.schedule &&
      current.timezone === cfg.timezone &&
      current.enabled === cfg.enabled
    ) {
      return; // unchanged
    }

    if (current?.task) {
      void current.task.destroy();
    }

    let task: ScheduledTask | null = null;
    if (cfg.enabled) {
      if (!cron.validate(cfg.schedule)) {
        console.warn(`[cron] ${key}: invalid cron expression "${cfg.schedule}" — job disabled until fixed`);
      } else if (!isValidTimezone(cfg.timezone)) {
        console.warn(`[cron] ${key}: invalid timezone "${cfg.timezone}" — job disabled until fixed`);
      } else {
        task = cron.schedule(cfg.schedule, run, { timezone: cfg.timezone });
        console.log(
          `[cron] ${key} scheduled: "${cfg.schedule}" (${cfg.timezone})${cfg.source === 'database' ? ' [db]' : ''}`,
        );
      }
    } else {
      console.log(`[cron] ${key} disabled (${cfg.source})`);
    }

    active.set(key, { schedule: cfg.schedule, timezone: cfg.timezone, enabled: cfg.enabled, task });
  }

  async function sync(): Promise<void> {
    const dbConfigs = await loadDbConfigs();
    if (dbConfigs === null) return;
    for (const meta of CRON_JOBS) {
      const run = runners[meta.key];
      if (!run) {
        console.warn(`[cron] no runner bound for job "${meta.key}" — skipping`);
        continue;
      }
      const cfg = dbConfigs.get(meta.key) ?? envCronConfig(meta);
      apply(meta.key, cfg, run);
    }
  }

  void sync();
  setInterval(() => {
    void sync();
  }, SYNC_INTERVAL_MS);
}
