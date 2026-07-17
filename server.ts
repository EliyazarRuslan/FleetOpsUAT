/**
 * Socket.io + background-scheduler entrypoint.
 * Run alongside Next.js: npx tsx server.ts
 */
import cron from 'node-cron';
import { initSocketServer } from './src/server/socket';
import { runFleetListingImport } from './src/server/imports/fleetListingImport';
import { runEscalationSweep } from './src/server/workflow/escalation';
import { writeUtilizationSnapshot } from './src/server/utilization';
import { runCarryForwardSweep } from './src/server/detailing/carryForward';

initSocketServer();
console.log('[server] Socket.io server started');

// Daily fleet-listing sync. Runs at 02:00 Singapore time. Skip-if-unchanged
// is on: the runner reads Maximo's row count + MAX(statusdate), compares
// against the last successful sync, and short-circuits when nothing has
// moved. Override the schedule with FLEET_LISTING_CRON (5-field cron). Set
// FLEET_LISTING_CRON=off to disable the job entirely.
const fleetCron = (process.env.FLEET_LISTING_CRON ?? '0 2 * * *').trim();

if (fleetCron.toLowerCase() === 'off' || fleetCron === '') {
  console.log('[server] Fleet Listing cron disabled (FLEET_LISTING_CRON=off)');
} else if (!cron.validate(fleetCron)) {
  console.warn(
    `[server] FLEET_LISTING_CRON value "${fleetCron}" is not a valid cron expression — fleet sync disabled`,
  );
} else {
  cron.schedule(
    fleetCron,
    async () => {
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
    {
      timezone: process.env.FLEET_LISTING_CRON_TZ ?? 'Asia/Singapore',
    },
  );
  console.log(
    `[server] Fleet Listing cron scheduled: "${fleetCron}" (${process.env.FLEET_LISTING_CRON_TZ ?? 'Asia/Singapore'})`,
  );
}

// Workflow SLA escalation sweep. Runs every 5 minutes by default, checking
// for pending workflow instances past their due_at and escalating them.
// Idempotent: the sweep's own escalated_at guard prevents re-escalating an
// instance on the next tick. Override the schedule with
// WORKFLOW_ESCALATION_CRON (5-field cron). Set WORKFLOW_ESCALATION_CRON=off
// to disable the job entirely.
const escalationCron = (process.env.WORKFLOW_ESCALATION_CRON ?? '*/5 * * * *').trim();

if (escalationCron.toLowerCase() === 'off' || escalationCron === '') {
  console.log('[server] Workflow escalation cron disabled (WORKFLOW_ESCALATION_CRON=off)');
} else if (!cron.validate(escalationCron)) {
  console.warn(
    `[server] WORKFLOW_ESCALATION_CRON value "${escalationCron}" is not a valid cron expression — escalation sweep disabled`,
  );
} else {
  cron.schedule(
    escalationCron,
    async () => {
      const t0 = Date.now();
      console.log('[escalation-cron] tick — sweeping overdue workflow instances…');
      try {
        const res = await runEscalationSweep();
        const ms = Date.now() - t0;
        console.log(
          `[escalation-cron] escalated ${res.escalated}${res.errors.length ? ` • errors ${res.errors.length}` : ''} in ${ms}ms`,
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
    {
      timezone: process.env.WORKFLOW_ESCALATION_CRON_TZ ?? 'Asia/Singapore',
    },
  );
  console.log(
    `[server] Workflow escalation cron scheduled: "${escalationCron}" (${process.env.WORKFLOW_ESCALATION_CRON_TZ ?? 'Asia/Singapore'})`,
  );
}

// Daily vehicle-utilization snapshot (combined MX + FleetOps). Runs at 23:50
// Singapore time — end of day, matching the MX sp_CalcDailyUtilization
// convention that utilization is the status at the close of each day.
// Idempotent per (date, product, subgroup) via MERGE, so a re-run only
// refreshes the same day. Override with UTILIZATION_CRON; set to off to
// disable. Requires fc_utilization_snapshots (scripts/add-utilization-snapshots.ts).
const utilizationCron = (process.env.UTILIZATION_CRON ?? '50 23 * * *').trim();

if (utilizationCron.toLowerCase() === 'off' || utilizationCron === '') {
  console.log('[server] Utilization snapshot cron disabled (UTILIZATION_CRON=off)');
} else if (!cron.validate(utilizationCron)) {
  console.warn(
    `[server] UTILIZATION_CRON value "${utilizationCron}" is not a valid cron expression — utilization snapshot disabled`,
  );
} else {
  cron.schedule(
    utilizationCron,
    async () => {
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
    {
      timezone: process.env.UTILIZATION_CRON_TZ ?? 'Asia/Singapore',
    },
  );
  console.log(
    `[server] Utilization snapshot cron scheduled: "${utilizationCron}" (${process.env.UTILIZATION_CRON_TZ ?? 'Asia/Singapore'})`,
  );
}

// Nightly carry-forward: untouched detailing jobs (PENDING, unattended,
// timed slots) roll to the next working day (skips Sundays +
// fc_public_holidays), leaving a move-trail row for ghosts/journey.
// Override with CARRY_FORWARD_CRON; set to off to disable.
const carryCron = (process.env.CARRY_FORWARD_CRON ?? '0 20 * * *').trim();

if (carryCron.toLowerCase() === 'off' || carryCron === '') {
  console.log('[server] Carry-forward cron disabled (CARRY_FORWARD_CRON=off)');
} else if (!cron.validate(carryCron)) {
  console.warn(
    `[server] CARRY_FORWARD_CRON value "${carryCron}" is not a valid cron expression — carry-forward disabled`,
  );
} else {
  cron.schedule(
    carryCron,
    async () => {
      const t0 = Date.now();
      console.log('[carry-forward-cron] tick — rolling untouched jobs to the next working day…');
      try {
        const res = await runCarryForwardSweep();
        console.log(
          `[carry-forward-cron] scanned ${res.scanned} • carried ${res.carried}${res.toDate ? ` → ${res.toDate}` : ''}${res.errors.length ? ` • errors ${res.errors.length}` : ''} in ${Date.now() - t0}ms`,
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
    {
      timezone: process.env.CARRY_FORWARD_CRON_TZ ?? 'Asia/Singapore',
    },
  );
  console.log(
    `[server] Carry-forward cron scheduled: "${carryCron}" (${process.env.CARRY_FORWARD_CRON_TZ ?? 'Asia/Singapore'})`,
  );
}
