/**
 * Socket.io + background-scheduler entrypoint.
 * Run alongside Next.js: npx tsx server.ts
 *
 * Cron schedules are admin-configurable (Settings → Scheduled Jobs,
 * fc_cron_settings). The scheduler re-reads the table every minute and
 * live-reschedules changed jobs; env vars (FLEET_LISTING_CRON etc.) remain
 * the fallback when no DB row exists. Job metadata lives in
 * src/server/cron/registry.ts.
 */
import dotenv from 'dotenv';
// Match IIS / Next: load `.env` then `.env.local` (local wins). Socket-only
// `.env.local` left DB_PASSWORD unset under PM2 and broke cron + escalation.
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });
import { initSocketServer } from './src/server/socket';
import { startCronScheduler } from './src/server/cron/manager';
import { runFleetListingImport } from './src/server/imports/fleetListingImport';
import { runEscalationSweep } from './src/server/workflow/escalation';
import { writeUtilizationSnapshot } from './src/server/utilization';
import { runAgreementRefresh } from './src/server/detailing/agreementRefresh';
import { runCarryForwardSweep } from './src/server/detailing/carryForward';
import { reconcileVendorApprovals } from './src/server/vendorPortal/reconcile';
import { runMaximoSync } from './src/server/maximo/runSync';
import { runMaximoReconcile } from './src/server/maximo/reconcile';
import { runMaximoStatusPoll } from './src/server/maximo/statusPoll';
import { runLimousineAutoComplete } from './src/server/limousineAutoComplete';
import { runLimoInvoiceSender } from './src/server/limoInvoice/runSender';

initSocketServer();
console.log('[server] Socket.io server started');

startCronScheduler({
  // Daily full reconciliation includes non-status changes and failed prior writes.
  fleet_listing: async () => {
    const t0 = Date.now();
    console.log('[fleet-cron] tick — checking Maximo for fleet changes…');
    try {
      const res = await runFleetListingImport({ force: false });
      const ms = Date.now() - t0;
      if (res.status === 'SKIPPED') {
        console.log(`[fleet-cron] no changes (${res.skipReason}) in ${ms}ms`);
      } else if (res.status === 'OK') {
        console.log(
          `[fleet-cron] synced — scanned ${res.scanned} • created ${res.created} • updated ${res.updated} • idle ${res.idle} • removed ${res.deletedStale}${res.errors.length ? ` • errors ${res.errors.length}` : ''} in ${ms}ms`,
        );
      } else {
        console.error(`[fleet-cron] failed: ${res.errors.join('; ')}`);
      }
    } catch (e) {
      console.error('[fleet-cron] uncaught failure:', e);
    }
  },

  // Workflow SLA escalation sweep — escalates pending workflow instances
  // past their due_at. Idempotent: the sweep's own escalated_at guard
  // prevents re-escalating an instance on the next tick.
  workflow_escalation: async () => {
    const t0 = Date.now();
    console.log('[escalation-cron] tick — sweeping overdue workflow instances…');
    try {
      const res = await runEscalationSweep();
      console.log(
        `[escalation-cron] escalated ${res.escalated}${res.errors.length ? ` • errors ${res.errors.length}` : ''} in ${Date.now() - t0}ms`,
      );
      // Surface per-instance failure details, not just the count — a
      // permanently failing instance must be diagnosable from the logs.
      if (res.errors.length) {
        console.error(`[escalation-cron] sweep errors: ${res.errors.join('; ')}`);
      }
    } catch (e) {
      console.error('[escalation-cron] uncaught failure:', e);
    }
  },

  // Daily vehicle-utilization snapshot (combined MX + FleetOps) at end of
  // day, matching the MX sp_CalcDailyUtilization convention. Idempotent per
  // (date, product, subgroup) via MERGE. Requires fc_utilization_snapshots
  // (scripts/add-utilization-snapshots.ts).
  utilization_snapshot: async () => {
    const t0 = Date.now();
    console.log('[utilization-cron] tick — writing daily utilization snapshot…');
    try {
      const res = await writeUtilizationSnapshot();
      console.log(`[utilization-cron] wrote ${res.rows} rows in ${Date.now() - t0}ms`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/fc_utilization_snapshots/i.test(message) && /invalid object/i.test(message)) {
        console.error('[utilization-cron] fc_utilization_snapshots missing — run scripts/add-utilization-snapshots.ts');
      } else {
        console.error('[utilization-cron] failed:', e);
      }
    }
  },

  // Nightly carry-forward: untouched detailing jobs (PENDING, unattended,
  // timed slots) roll to the next working day (skips Sundays +
  // fc_public_holidays), leaving a move-trail row for ghosts/journey.
  carry_forward: async () => {
    const t0 = Date.now();
    console.log('[carry-forward-cron] tick — rolling untouched jobs to the next working day…');
    try {
      const res = await runCarryForwardSweep();
      console.log(
        `[carry-forward-cron] scanned ${res.scanned} • carried ${res.carried}${res.toDate ? ` → ${res.toDate}` : ''} • waitlisted ${res.waitlisted}${res.errors.length ? ` • errors ${res.errors.length}` : ''} in ${Date.now() - t0}ms`,
      );
      if (res.errors.length) console.error(`[carry-forward-cron] errors: ${res.errors.join('; ')}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/fc_detailing_job_moves|fc_public_holidays/i.test(message) && /invalid object/i.test(message)) {
        console.error('[carry-forward-cron] tables missing — run scripts/add-job-carry-forward.ts');
      } else {
        console.error('[carry-forward-cron] failed:', e);
      }
    }
  },

  // Vendor portal: re-route PENDING vendor quotes left without an open
  // approval (crash between commit and routing). Never throws; no-op until
  // scripts/add-vendor-portal.ts has run.
  vendor_approval_reconcile: async () => {
    const t0 = Date.now();
    const res = await reconcileVendorApprovals();
    if (res.scanned > 0 || res.failed > 0) {
      console.log(
        `[vendor-reconcile-cron] scanned ${res.scanned} • routed ${res.routed} • skipped ${res.skipped}${res.failed ? ` • failed ${res.failed}` : ''} in ${Date.now() - t0}ms`,
      );
    }
  },

  // Maximo work-order sync: push approved quotations, then read statuses back.
  // Both return at once while MAXIMO_SYNC_MODE is off and never throw.
  maximo_wo_sync: async () => {
    const t0 = Date.now();
    const res = await runMaximoSync();
    if (!res.skipped && (res.marked || res.synced || res.held || res.retried || res.failed)) {
      console.log(
        `[maximo-sync-cron] marked ${res.marked} • synced ${res.synced} • held ${res.held} • retried ${res.retried} • failed ${res.failed} in ${Date.now() - t0}ms`,
      );
    }
  },
  'agreement-refresh': runAgreementRefresh,
  maximo_wo_status: async () => {
    const t0 = Date.now();
    const res = await runMaximoStatusPoll();
    if (!res.skipped && (res.read || res.changed)) {
      console.log(`[maximo-status-cron] read ${res.read} • changed ${res.changed} in ${Date.now() - t0}ms`);
    }
  },
  maximo_reconcile: async () => {
    const t0 = Date.now();
    const res = await runMaximoReconcile();
    if (!res.skipped && (res.findings > 0 || res.emailed)) {
      console.log(`[maximo-reconcile-cron] ${res.findings} finding(s) • ${res.emailed ? 'e-mailed' : 'not e-mailed'} in ${Date.now() - t0}ms`);
    }
  },

  // Every minute: Assigned limousine jobs 24h past their pickup (Transfer) / dropoff (Disposal) → COMPLETED.
  // Quiet unless something completed or failed (it runs every minute).
  limousine_auto_complete: async () => {
    try {
      const res = await runLimousineAutoComplete();
      if (res.completed) console.log(`[limousine-auto-complete-cron] completed ${res.completed} of ${res.scanned} pending`);
      if (res.errors.length) console.error(`[limousine-auto-complete-cron] errors: ${res.errors.join('; ')}`);
    } catch (e) {
      console.error('[limousine-auto-complete-cron] failed:', e);
    }
  },

  // Every minute: queued Limousine / Chauffeur invoices → Maximo, one at a time.
  // Returns at once while LIMO_MX_INVOICE_MODE is off and never throws.
  limousine_mx_invoice: async () => {
    const t0 = Date.now();
    const res = await runLimoInvoiceSender();
    if (res.sent || res.retried || res.failed) {
      console.log(`[limo-mx-invoice-cron] sent ${res.sent} • retried ${res.retried} • failed ${res.failed} in ${Date.now() - t0}ms`);
    }
  },
});
