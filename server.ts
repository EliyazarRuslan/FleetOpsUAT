/**
 * Socket.io + background-scheduler entrypoint.
 * Run alongside Next.js: npx tsx server.ts
 */
import cron from 'node-cron';
import { initSocketServer } from './src/server/socket';
import { runFleetListingImport } from './src/server/imports/fleetListingImport';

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
