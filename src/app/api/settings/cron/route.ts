import { NextRequest, NextResponse } from 'next/server';
import cron from 'node-cron';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import {
  CRON_JOBS,
  envCronConfig,
  isValidTimezone,
  type CronConfigSource,
} from '@/server/cron/registry';

/**
 * Settings → Scheduled Jobs (super_admin only).
 *
 * GET  — every registered cron job with its effective config (DB row wins,
 *        else env var, else built-in default) and a next-run preview.
 * PUT  — upsert one job's schedule/timezone/enabled into fc_cron_settings.
 *        The scheduler in server.ts re-reads the table every minute, so
 *        changes apply without a restart.
 */

interface DbCronRow {
  job_key: string;
  schedule: string;
  timezone: string;
  enabled: boolean;
  updated_at: Date;
  updated_by: string | null;
}

/** Next-run preview for a valid schedule; null when disabled/invalid. */
function nextRunIso(schedule: string, timezone: string, enabled: boolean): string | null {
  if (!enabled || !cron.validate(schedule) || !isValidTimezone(timezone)) return null;
  try {
    const task = cron.createTask(schedule, () => {}, { timezone });
    const next = task.getNextRun();
    void task.destroy();
    return next ? next.toISOString() : null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const dbRows = new Map<string, DbCronRow>();
    let tableReady = true;
    try {
      const pool = await getReadPool();
      const res = await pool
        .request()
        .query('SELECT job_key, schedule, timezone, enabled, updated_at, updated_by FROM fc_cron_settings');
      for (const row of res.recordset as DbCronRow[]) dbRows.set(row.job_key, row);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/fc_cron_settings/i.test(message) && /invalid object/i.test(message)) {
        tableReady = false;
      } else {
        throw err;
      }
    }

    const jobs = CRON_JOBS.map((meta) => {
      const row = dbRows.get(meta.key);
      const cfg = row
        ? {
            schedule: row.schedule,
            timezone: row.timezone,
            enabled: Boolean(row.enabled),
            source: 'database' as CronConfigSource,
          }
        : envCronConfig(meta);
      return {
        key: meta.key,
        label: meta.label,
        description: meta.description,
        defaultSchedule: meta.defaultSchedule,
        schedule: cfg.schedule,
        timezone: cfg.timezone,
        enabled: cfg.enabled,
        source: cfg.source,
        nextRun: nextRunIso(cfg.schedule, cfg.timezone, cfg.enabled),
        updatedAt: row?.updated_at?.toISOString() ?? null,
        updatedBy: row?.updated_by ?? null,
      };
    });

    return NextResponse.json({ success: true, data: { tableReady, jobs } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/cron GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load scheduled jobs' }, { status: 500 });
  }
}

const putSchema = z.object({
  jobKey: z.enum(CRON_JOBS.map((j) => j.key) as [string, ...string[]]),
  schedule: z.string().trim().min(1).max(100),
  timezone: z.string().trim().min(1).max(64),
  enabled: z.boolean(),
});

export async function PUT(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);
    const body = putSchema.parse(await request.json());

    if (!cron.validate(body.schedule)) {
      return NextResponse.json(
        { success: false, error: `"${body.schedule}" is not a valid cron expression (5-field, e.g. "0 20 * * *")` },
        { status: 400 },
      );
    }
    if (!isValidTimezone(body.timezone)) {
      return NextResponse.json(
        { success: false, error: `"${body.timezone}" is not a valid IANA timezone (e.g. "Asia/Singapore")` },
        { status: 400 },
      );
    }

    const pool = await getPool();
    await pool.request()
      .input('key', sql.NVarChar(50), body.jobKey)
      .input('schedule', sql.NVarChar(100), body.schedule)
      .input('tz', sql.NVarChar(64), body.timezone)
      .input('enabled', sql.Bit, body.enabled ? 1 : 0)
      .input('by', sql.NVarChar(200), user.email)
      .query(`
        MERGE fc_cron_settings AS t
        USING (SELECT @key AS job_key) AS s
        ON t.job_key = s.job_key
        WHEN MATCHED THEN UPDATE SET
          schedule = @schedule, timezone = @tz, enabled = @enabled,
          updated_at = SYSUTCDATETIME(), updated_by = @by
        WHEN NOT MATCHED THEN
          INSERT (job_key, schedule, timezone, enabled, updated_by)
          VALUES (@key, @schedule, @tz, @enabled, @by);
      `);

    return NextResponse.json({
      success: true,
      data: { nextRun: nextRunIso(body.schedule, body.timezone, body.enabled) },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/fc_cron_settings/i.test(message) && /invalid object/i.test(message)) {
      return NextResponse.json(
        { success: false, error: 'fc_cron_settings table missing — run scripts/add-cron-settings.ts first' },
        { status: 409 },
      );
    }
    console.error('[settings/cron PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save scheduled job' }, { status: 500 });
  }
}
