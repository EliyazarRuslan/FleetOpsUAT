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
  {
    key: 'maximo_wo_sync',
    label: 'Maximo Work-Order Sync',
    description:
      'Pushes approved vendor quotations to Maximo as work orders: marks changed jobs, then creates, adopts or updates each work order. Runs only while Maximo sync is switched on.',
    envVar: 'MAXIMO_WO_SYNC_CRON',
    tzEnvVar: 'MAXIMO_WO_SYNC_CRON_TZ',
    defaultSchedule: '* * * * *',
  },
  {
    key: 'agreement-refresh',
    label: 'Agreement status from Maximo',
    description: 'Fill missing live agreements and refresh agreement statuses on open detailing jobs.',
    envVar: 'AGREEMENT_REFRESH_CRON',
    tzEnvVar: 'AGREEMENT_REFRESH_CRON_TZ',
    defaultSchedule: '*/10 * * * *',
  },
  {
    key: 'maximo_wo_status',
    label: 'Maximo Work-Order Status Reader',
    description:
      'Reads the current status of open Maximo work orders and stores it on the linked jobs. Runs only while Maximo sync is switched on.',
    envVar: 'MAXIMO_WO_STATUS_CRON',
    tzEnvVar: 'MAXIMO_WO_STATUS_CRON_TZ',
    defaultSchedule: '*/5 * * * *',
  },
  {
    key: 'maximo_reconcile',
    label: 'Maximo Reconciliation',
    description:
      'Compares FleetOps work-order links against Maximo during working hours and flags drift. Runs only while Maximo sync is switched on.',
    envVar: 'MAXIMO_RECONCILE_CRON',
    tzEnvVar: 'MAXIMO_RECONCILE_CRON_TZ',
    defaultSchedule: '0 8-18 * * 1-6',
  },
  {
    key: 'limousine_auto_complete',
    label: 'Limousine Auto-Complete',
    description:
      'Marks Assigned limousine jobs COMPLETED once 24h have passed since their dropoff (a Transfer with no dropoff time: pickup + 1 hour). Idempotent — only PENDING jobs are updated.',
    envVar: 'LIMOUSINE_AUTO_COMPLETE_CRON',
    tzEnvVar: 'LIMOUSINE_AUTO_COMPLETE_CRON_TZ',
    defaultSchedule: '* * * * *',
  },
  {
    key: 'limousine_mx_invoice',
    label: 'Limousine Invoice Sender',
    description:
      'Sends queued Limousine and Chauffeur job invoices to Maximo, one at a time, and stores the invoice number returned. Failed sends are retried with a growing wait. Runs only while Maximo invoicing is switched on.',
    envVar: 'LIMOUSINE_MX_INVOICE_CRON',
    tzEnvVar: 'LIMOUSINE_MX_INVOICE_CRON_TZ',
    defaultSchedule: '* * * * *',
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
