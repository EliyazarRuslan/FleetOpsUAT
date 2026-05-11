/**
 * Firebase Cloud Messaging (FCM) bridge.
 *
 * - Reads credentials from FCM_SERVICE_ACCOUNT_JSON (inline JSON string) or
 *   FCM_SERVICE_ACCOUNT_PATH (path to a service account JSON file).
 * - Initializes a single shared firebase-admin app lazily on first push.
 * - If neither env var is set, or firebase-admin is not installed, all
 *   functions become no-ops returning { sent: 0, failed: 0 }.
 *
 * The firebase-admin package is loaded via dynamic import() so that this module
 * is safe to import from anywhere (including Next.js build) even when the
 * package or env vars are missing.
 */
import fs from 'node:fs';
import { db } from '@/server/db';

export interface PushNotification {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushResult {
  sent: number;
  failed: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminApp = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Messaging = any;

let initialized = false;
let adminApp: AdminApp | null = null;
let warned = false;

function warnOnce(message: string): void {
  if (!warned) {
    console.warn(`[fcm] ${message}`);
    warned = true;
  }
}

function loadServiceAccount(): Record<string, unknown> | null {
  const inline = process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (inline && inline.trim().length > 0) {
    try {
      return JSON.parse(inline) as Record<string, unknown>;
    } catch (err) {
      console.warn('[fcm] FCM_SERVICE_ACCOUNT_JSON is not valid JSON:', err);
      return null;
    }
  }

  const path = process.env.FCM_SERVICE_ACCOUNT_PATH;
  if (path && path.trim().length > 0) {
    try {
      const raw = fs.readFileSync(path, 'utf8');
      return JSON.parse(raw) as Record<string, unknown>;
    } catch (err) {
      console.warn(`[fcm] Could not read FCM_SERVICE_ACCOUNT_PATH=${path}:`, err);
      return null;
    }
  }

  return null;
}

/**
 * Lazily initialize the firebase-admin app. Returns null if:
 *  - firebase-admin is not installed
 *  - no credentials are configured
 *  - initialization throws
 * Safe to call many times — only the first call performs real work.
 */
async function getAdminApp(): Promise<AdminApp | null> {
  if (initialized) return adminApp;
  initialized = true;

  const serviceAccount = loadServiceAccount();
  if (!serviceAccount) {
    warnOnce(
      'FCM not configured — set FCM_SERVICE_ACCOUNT_JSON or FCM_SERVICE_ACCOUNT_PATH to enable push',
    );
    return null;
  }

  try {
    // Dynamic import so missing package / missing creds don't break the app.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // react-doctor-disable-next-line react-doctor/no-dynamic-import-path -- intentional opaque import: firebase-admin is optional; cast to string + webpackIgnore prevents the bundler from failing when the package is absent
    const admin: any = await import(/* webpackIgnore: true */ 'firebase-admin' as string);
    const { initializeApp, getApps, cert } = admin.default ?? admin;

    const existing = getApps();
    if (existing.length > 0) {
      adminApp = existing[0];
    } else {
      adminApp = initializeApp({
        credential: cert(serviceAccount as Parameters<typeof cert>[0]),
      });
    }
    return adminApp;
  } catch (err) {
    warnOnce(
      `firebase-admin not available — push disabled. Install with: npm install firebase-admin. Error: ${String(err)}`,
    );
    adminApp = null;
    return null;
  }
}

async function getMessagingClient(): Promise<Messaging | null> {
  const app = await getAdminApp();
  if (!app) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    // react-doctor-disable-next-line react-doctor/no-dynamic-import-path -- intentional opaque import: firebase-admin is optional; cast to string + webpackIgnore prevents the bundler from failing when the package is absent
    const admin: any = await import(/* webpackIgnore: true */ 'firebase-admin' as string);
    const { getMessaging } = admin.messaging ? admin : (admin.default ?? admin);
    if (typeof getMessaging === 'function') {
      return getMessaging(app);
    }
    // Fallback: namespace API
    return app.messaging();
  } catch (err) {
    console.warn('[fcm] Failed to get messaging client:', err);
    return null;
  }
}

async function sendToTokens(
  tokens: string[],
  notification: PushNotification,
): Promise<PushResult> {
  if (tokens.length === 0) return { sent: 0, failed: 0 };

  const messaging = await getMessagingClient();
  if (!messaging) return { sent: 0, failed: 0 };

  // Deduplicate and strip empties in a single pass.
  const unique = Array.from(tokens.reduce<Set<string>>((s, t) => {
    const trimmed = t.trim();
    if (trimmed.length > 0) s.add(trimmed);
    return s;
  }, new Set()));
  if (unique.length === 0) return { sent: 0, failed: 0 };

  try {
    const response = await messaging.sendEachForMulticast({
      tokens: unique,
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: notification.data,
      android: {
        priority: 'high',
      },
    });
    return {
      sent: typeof response.successCount === 'number' ? response.successCount : 0,
      failed: typeof response.failureCount === 'number' ? response.failureCount : 0,
    };
  } catch (err) {
    console.warn('[fcm] sendEachForMulticast failed:', err);
    return { sent: 0, failed: unique.length };
  }
}

async function collectTokensForMobileUserIds(mobileUserIds: string[]): Promise<string[]> {
  if (mobileUserIds.length === 0) return [];
  try {
    const devices = await db.mobileDevice.findMany({
      where: { mobileUserId: { in: mobileUserIds } },
      select: { fcmToken: true },
    });
    return devices.reduce<string[]>((acc, d) => {
      if (d.fcmToken) acc.push(d.fcmToken);
      return acc;
    }, []);
  } catch (err) {
    console.warn('[fcm] Failed to load mobile devices:', err);
    return [];
  }
}

/**
 * Send a push to every mobile device linked to the MobileUser whose email
 * matches the web User's email. Resolves quietly when the web user or any
 * mobile user cannot be found.
 */
export async function sendPushToUser(
  webUserId: number,
  notification: PushNotification,
): Promise<PushResult> {
  try {
    const webUser = await db.user.findUnique({
      where: { id: webUserId },
      select: { email: true },
    });
    if (!webUser?.email) return { sent: 0, failed: 0 };

    const mobileUsers = await db.mobileUser.findMany({
      where: { email: webUser.email, active: true },
      select: { id: true },
    });
    if (mobileUsers.length === 0) return { sent: 0, failed: 0 };

    const tokens = await collectTokensForMobileUserIds(mobileUsers.map((u) => u.id));
    return sendToTokens(tokens, notification);
  } catch (err) {
    console.warn('[fcm] sendPushToUser failed:', err);
    return { sent: 0, failed: 0 };
  }
}

