import { pushConfig, sendPush } from './push';
import {
  countUnread,
  deleteSubscription,
  insertNotification,
  isMissingTable,
  listSubscriptions,
  markDelivered,
  type NewNotification,
} from './store';

export interface NotifyResult {
  stored: boolean;
  /** Phones the alert reached. */
  pushed: number;
}

/**
 * Put an alert in a CCR's bell and push it to every phone they turned alerts
 * on for. Dead subscriptions (404/410) are removed. Never throws for a
 * missing table — the migration may not have run yet on this environment.
 */
export async function notifyMobileUser(mobileUserId: string, n: NewNotification): Promise<NotifyResult> {
  let id: number | null;
  try {
    id = await insertNotification(mobileUserId, n);
  } catch (err) {
    if (isMissingTable(err)) {
      console.error('[notify] fc_mobile_notifications missing — run scripts/add-mobile-notifications.ts');
      return { stored: false, pushed: 0 };
    }
    throw err;
  }
  if (id === null) return { stored: false, pushed: 0 }; // same alert just sent

  const config = pushConfig();
  if (!config) return { stored: true, pushed: 0 };

  const subs = await listSubscriptions(mobileUserId);
  if (subs.length === 0) return { stored: true, pushed: 0 };

  const badge = await countUnread(mobileUserId);
  const payload = {
    title: n.title,
    body: n.body ?? '',
    url: n.url ?? '/m',
    tag: n.dedupeKey ?? `n${id}`,
    badge,
  };
  const outcomes = await Promise.all(subs.map(async (s) => {
    const outcome = await sendPush(config, s, payload);
    if (outcome === 'gone') await deleteSubscription(s.endpoint).catch((e) => console.error('[notify] prune failed:', e));
    if (outcome === 'sent') await markDelivered(s.id).catch((e) => console.error('[notify] stamp failed:', e));
    return outcome;
  }));
  return { stored: true, pushed: outcomes.filter((o) => o === 'sent').length };
}
