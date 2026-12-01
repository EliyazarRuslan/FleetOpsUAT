/**
 * Generate the Web Push (VAPID) key pair for phone job alerts.
 *
 * Run once per environment and paste the three lines into that server's
 * .env.local, then restart the app. Keep the private key secret; changing the
 * pair later makes every phone turn alerts on again.
 *
 *   npx tsx scripts/generate-vapid-keys.ts
 */
import webpush from 'web-push';

const { publicKey, privateKey } = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log('VAPID_SUBJECT=mailto:<an IT or ops mailbox Apple/Google can contact>');
