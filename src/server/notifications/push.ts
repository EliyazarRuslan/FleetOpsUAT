import webpush from 'web-push';

/**
 * Web Push (VAPID) delivery. Configured by three env vars on the app server:
 *
 *   VAPID_PUBLIC_KEY   — base64url public key (handed to the phone)
 *   VAPID_PRIVATE_KEY  — base64url private key (server only, never logged)
 *   VAPID_SUBJECT      — mailto: or https: contact Apple/Google can reach
 *
 * Generate the pair once with `npx tsx scripts/generate-vapid-keys.ts`.
 * Without them push is off: the bell still lists alerts, nothing is pushed.
 * Outbound HTTPS to the push services (fcm.googleapis.com, web.push.apple.com,
 * *.push.services.mozilla.com) must be open; HTTPS_PROXY is honoured.
 */

/**
 * Push services a browser subscription may point at. The server POSTs to the
 * endpoint, so anything else (an internal https host) is refused — otherwise a
 * signed-in user could make the server call any URL (SSRF).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,                 // Chrome, Edge on Android, Samsung Internet
  /^(web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)$/, // Safari / iOS home-screen apps
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^[a-z0-9-]+\.notify\.windows\.com$/,     // Edge on Windows
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && (url.port === '' || url.port === '443') && PUSH_HOSTS.some((re) => re.test(url.hostname));
}

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export function pushConfig(): PushConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** What the phone shows; read by public/sw-push-handlers.js. */
export interface PushPayload {
  title: string;
  body: string;
  /** In-app path opened when the alert is tapped. */
  url: string;
  /** Collapses repeat alerts for the same job into one on the lock screen. */
  tag: string;
  /** Unread count for the home-screen icon badge. */
  badge: number;
}

export type PushOutcome = 'sent' | 'gone' | 'failed';

/** 404/410 from the push service: the phone unsubscribed or the app was removed. */
function isGone(err: unknown): boolean {
  const status = (err as { statusCode?: number } | null)?.statusCode;
  return status === 404 || status === 410;
}

export async function sendPush(
  config: PushConfig,
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
): Promise<PushOutcome> {
  if (!isAllowedPushEndpoint(sub.endpoint)) return 'gone';
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      {
        vapidDetails: { subject: config.subject, publicKey: config.publicKey, privateKey: config.privateKey },
        TTL: 6 * 60 * 60, // an assignment older than 6 h is stale news
        urgency: 'high',
        topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined,
        ...(process.env.HTTPS_PROXY ? { proxy: process.env.HTTPS_PROXY } : {}),
      },
    );
    return 'sent';
  } catch (err) {
    if (isGone(err)) return 'gone';
    const status = (err as { statusCode?: number } | null)?.statusCode;
    // Host only — the endpoint path identifies the device.
    let host = 'unknown';
    try { host = new URL(sub.endpoint).host; } catch { /* keep unknown */ }
    console.error(`[push] send failed (${status ?? 'network'}) to ${host}:`, (err as Error)?.message);
    return 'failed';
  }
}
