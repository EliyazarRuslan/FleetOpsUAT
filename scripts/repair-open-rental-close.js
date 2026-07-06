/**
 * Backfill detailing job + mobile dispatch completion when a rental was
 * closed on web before finalizeOpenRentalClose synced mobile state.
 *
 * Usage: npx tsx scripts/repair-open-rental-close.js GBB3335E
 */
import 'dotenv/config';
import { repairStaleOpenRentalClose } from '../src/server/closeRental.ts';

const vehicle = (process.argv[2] || '').trim().toUpperCase();
if (!vehicle) {
  console.error('Usage: npx tsx scripts/repair-open-rental-close.js <VEHICLE_NO>');
  process.exit(1);
}

(async () => {
  await repairStaleOpenRentalClose(vehicle);
  console.log(`Repaired open-rental close sync for ${vehicle}`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
