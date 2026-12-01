import type { PushReadiness } from '@/lib/mobile/pushClient';

export interface NotificationItem {
  id: number;
  kind: 'JOB_ASSIGNED' | 'TEST';
  title: string;
  body: string | null;
  url: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationsDto {
  items: NotificationItem[];
  unread: number;
  push: { configured: boolean; publicKey: string | null };
  /** False until the server's notification tables exist. */
  ready: boolean;
}

export const NOTIFICATIONS_QUERY_KEY = ['mobile-notifications'] as const;
export const NOTIFICATIONS_PATH = '/api/mobile/notifications';

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const sec = Math.max(0, Math.round((now.getTime() - then.getTime()) / 1000));
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} h ago`;
  const days = Math.round(hr / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short' });
}

/** Badge text: a number up to 9, then "9+". */
export function badgeText(unread: number): string | null {
  if (unread <= 0) return null;
  return unread > 9 ? '9+' : String(unread);
}

/** What the alerts card at the top of the sheet shows. */
export type AlertsCardState =
  | 'server-off'     // this server has no push keys yet — list still works
  | 'needs-install'  // iPhone in Safari: add to Home Screen first
  | 'off'            // can turn on
  | 'on'             // on for this phone
  | 'blocked'        // permission denied earlier
  | 'unsupported';   // browser has no Web Push

export function alertsCardState(args: {
  serverConfigured: boolean;
  readiness: PushReadiness;
  onForThisPhone: boolean;
}): AlertsCardState {
  if (!args.serverConfigured) return 'server-off';
  if (args.readiness === 'needs-install') return 'needs-install';
  if (args.readiness === 'unsupported') return 'unsupported';
  if (args.readiness === 'blocked') return 'blocked';
  return args.onForThisPhone ? 'on' : 'off';
}
