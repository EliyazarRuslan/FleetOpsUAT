/**
 * Phone side of job alerts (Web Push).
 *
 * Which worker receives the alerts depends on the host:
 *   - LAN / VPN hosts: the offline worker `/sw.js` (it imports the alert
 *     handlers) once ServiceWorkerRegister has installed it;
 *   - Entra App Proxy host (and dev): the alerts-only `/sw-push.js`, which
 *     has no fetch handler — the offline worker stays off there because it
 *     caused the login blink loop.
 */
import { mobileApi } from './client';

export const PUSH_WORKER = '/sw-push.js';

export function isAppProxyHost(hostname: string): boolean {
  return hostname.endsWith('.msappproxy.net') || hostname.endsWith('.internal');
}

/** A registration whose worker is the alerts-only one (kept on App Proxy hosts). */
export function isPushOnlyRegistration(reg: ServiceWorkerRegistration): boolean {
  const script = (reg.active ?? reg.waiting ?? reg.installing)?.scriptURL ?? '';
  return script.endsWith(PUSH_WORKER);
}

export type Platform = 'ios' | 'android' | 'other';

export function detectPlatform(ua: string): Platform {
  if (/iPad|iPhone|iPod/.test(ua)) return 'ios';
  // iPadOS 13+ reports itself as a Mac with touch.
  if (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/** Opened from the home screen (installed), not inside a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

/**
 * What this phone can do about alerts right now:
 *   ready             — can ask for permission and subscribe
 *   needs-install     — iPhone in Safari: alerts only work from the home-screen app
 *   blocked           — the CCR said "Don't allow" before; only phone settings can undo it
 *   unsupported       — this browser has no Web Push
 */
export type PushReadiness = 'ready' | 'needs-install' | 'blocked' | 'unsupported';

export function pushReadiness(env: {
  platform: Platform;
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  permission: NotificationPermission | 'unsupported';
}): PushReadiness {
  if (env.platform === 'ios' && !env.standalone) return 'needs-install';
  if (!env.hasServiceWorker || !env.hasPushManager || env.permission === 'unsupported') return 'unsupported';
  if (env.permission === 'denied') return 'blocked';
  return 'ready';
}

export function currentReadiness(): PushReadiness {
  if (typeof window === 'undefined') return 'unsupported';
  return pushReadiness({
    platform: detectPlatform(navigator.userAgent),
    standalone: isStandalone(),
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    permission: 'Notification' in window ? Notification.permission : 'unsupported',
  });
}

/** VAPID public key (base64url) → the bytes PushManager.subscribe wants. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** The registration that should receive alerts on this host (registered on demand). */
export async function pushRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  const proxy = isAppProxyHost(window.location.hostname);
  if (existing && (!proxy || isPushOnlyRegistration(existing))) return existing;
  await navigator.serviceWorker.register(PUSH_WORKER, { scope: '/' });
  return navigator.serviceWorker.ready;
}

/** This phone's subscription, if alerts are on for it. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

export type EnableOutcome = 'on' | 'denied' | 'dismissed';

/**
 * Ask permission (must run from a tap), subscribe, and register the
 * subscription with the server. Throws MobileApiError when the server refuses.
 */
export async function enableAlerts(publicKey: string): Promise<EnableOutcome> {
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return 'denied';
  if (permission !== 'granted') return 'dismissed';
  const reg = await pushRegistration();
  const key = base64UrlToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with another server key cannot receive our alerts.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const json = sub.toJSON();
  await mobileApi.post('/api/mobile/push', { endpoint: json.endpoint, keys: json.keys });
  return 'on';
}

export async function disableAlerts(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await mobileApi.del('/api/mobile/push', { endpoint: sub.endpoint }).catch((err) => {
    console.error('[push] server unsubscribe failed:', err);
  });
  await sub.unsubscribe();
}

/** True when this phone's subscription is on AND the server still has it for this user. */
export async function alertsOnForThisPhone(): Promise<boolean> {
  const sub = await currentSubscription();
  if (!sub || (typeof Notification !== 'undefined' && Notification.permission !== 'granted')) return false;
  const res = await mobileApi.put<{ on: boolean }>('/api/mobile/push', { endpoint: sub.endpoint });
  return res.on;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/** Home-screen icon badge — no-op where the Badging API is missing. */
export function setIconBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  const call = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.();
  call?.catch(() => undefined);
}
