/**
 * Cron job registry — metadata for every background job FleetOps schedules.
 *
 * Pure metadata (no runner imports) so both the scheduler process (server.ts)
 * and the Settings API route can share it. Effective config resolution order:
 * fc_cron_settings row (admin-configured) → env var → built-in default.
 */

export const DEFAULT_CRON_TIMEZONE = 'Asia/Singapore';

export interface CronJobMeta {
  /** Stable key — PK in fc_cron_settings and runner binding in server.ts. */
  key: string;
  label: string;
  description: string;
  /** Legacy env override (5-field cron, or "off" to disable). */
  envVar: string;
  /** Legacy env override for the timezone. */
  tzEnvVar: string;
  defaultSchedule: string;
}

export const CRON_JOBS: CronJobMeta[] = [
  {
    key: 'fleet_listing',
    label: 'Fleet Listing Sync',
    description:
      'Daily full Maximo → fc_fleet_listing reconciliation, including non-status edits and recovery from failed runs.',
    envVar: 'FLEET_LISTING_CRON',
    tzEnvVar: 'FLEET_LISTING_CRON_TZ',
    defaultSchedule: '0 2 * * *',
  },
  {
    key: 'workflow_escalation',
    label: 'Workflow Escalation Sweep',
    description:
      'Escalates pending workflow instances past their due_at. Idempotent per instance via the escalated_at guard.',
    envVar: 'WORKFLOW_ESCALATION_CRON',
    tzEnvVar: 'WORKFLOW_ESCALATION_CRON_TZ',
    defaultSchedule: '*/5 * * * *',
  },
  {
    key: 'utilization_snapshot',
    label: 'Utilization Snapshot',
    description:
      'Writes the daily vehicle-utilization snapshot (combined MX + FleetOps) at end of day. Idempotent per (date, product, subgroup) via MERGE.',
    envVar: 'UTILIZATION_CRON',
    tzEnvVar: 'UTILIZATION_CRON_TZ',
    defaultSchedule: '50 23 * * *',
  },
  {
    key: 'carry_forward',
    label: 'Detailing Carry-Forward',
    description:
      'Rolls untouched detailing jobs (PENDING, unattended, timed slots) to the next working day, skipping Sundays and fc_public_holidays.',
    envVar: 'CARRY_FORWARD_CRON',
    tzEnvVar: 'CARRY_FORWARD_CRON_TZ',
    defaultSchedule: '0 20 * * *',
  },
  {
    key: 'vendor_approval_reconcile',
    label: 'Vendor Quote Approval Reconciler',
    description:
      'Restarts approval for vendor-portal quotations left PENDING without an open workflow instance (crash, engine error, missing initiator). Skips quotes changed in the last 2 minutes or locked by an in-flight request. No-op until the vendor portal schema exists.',
    envVar: 'VENDOR_RECONCILE_CRON',
    tzEnvVar: 'VENDOR_RECONCILE_CRON_TZ',
    defaultSchedule: '*/10 * * * *',
  },
];

export type CronConfigSource = 'database' | 'env' | 'default';

export interface CronJobConfig {
  schedule: string;
  timezone: string;
  enabled: boolean;
  source: CronConfigSource;
}

/** Resolve a job's config from env/defaults — used when no DB row exists. */
export function envCronConfig(meta: CronJobMeta): CronJobConfig {
  const raw = (process.env[meta.envVar] ?? '').trim();
  const timezone = process.env[meta.tzEnvVar] ?? DEFAULT_CRON_TIMEZONE;
  if (!raw) {
    return { schedule: meta.defaultSchedule, timezone, enabled: true, source: 'default' };
  }
  if (raw.toLowerCase() === 'off') {
    return { schedule: meta.defaultSchedule, timezone, enabled: false, source: 'env' };
  }
  return { schedule: raw, timezone, enabled: true, source: 'env' };
}

/** True when the string is a usable IANA timezone (e.g. "Asia/Singapore"). */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
