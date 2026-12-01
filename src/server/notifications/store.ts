import crypto from 'crypto';
import { getPool, getReadPool, sql } from '@/lib/db';

/**
 * Phone notifications (the bell) and the Web Push subscriptions that deliver
 * them. Tables come from scripts/add-mobile-notifications.ts; until that has
 * run, reads answer empty and writes are skipped (see isMissingTable).
 */

export type NotificationKind = 'JOB_ASSIGNED' | 'TEST';

export interface MobileNotification {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string | null;
  url: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface PushSubscriptionRow {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface NewNotification {
  kind: NotificationKind;
  title: string;
  body?: string | null;
  url?: string | null;
  dedupeKey?: string | null;
}

/** SQL Server error 208 "Invalid object name": the migration has not run yet. */
export function isMissingTable(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { number?: unknown }).number === 208;
}

/** Bell list size; older alerts stay in the table but are not shown. */
export const LIST_LIMIT = 30;
/** The same assignment re-sent within this window does not ring twice. */
export const DEDUPE_MINUTES = 10;

interface NotificationRow {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string | null;
  url: string | null;
  created_at: Date;
  read_at: Date | null;
}

const toIso = (d: Date | null) => (d ? d.toISOString() : null);

export async function listNotifications(mobileUserId: string): Promise<{ items: MobileNotification[]; unread: number }> {
  const pool = await getReadPool();
  const res = await pool
    .request()
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<NotificationRow & { unread: number }>(`
      SELECT TOP ${LIST_LIMIT} id, kind, title, body, url, created_at, read_at,
             (SELECT COUNT(*) FROM fc_mobile_notifications u
              WHERE u.mobile_user_id = @user AND u.read_at IS NULL) AS unread
      FROM fc_mobile_notifications
      WHERE mobile_user_id = @user
      ORDER BY created_at DESC, id DESC
    `);
  return {
    items: res.recordset.map((r) => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      url: r.url,
      createdAt: r.created_at.toISOString(),
      readAt: toIso(r.read_at),
    })),
    unread: res.recordset[0]?.unread ?? 0,
  };
}

export async function countUnread(mobileUserId: string): Promise<number> {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<{ n: number }>('SELECT COUNT(*) AS n FROM fc_mobile_notifications WHERE mobile_user_id = @user AND read_at IS NULL');
  return res.recordset[0]?.n ?? 0;
}

/** Mark the caller's notifications read: the given ids, or all of them. */
export async function markRead(mobileUserId: string, ids: readonly number[] | 'all'): Promise<void> {
  const pool = await getPool();
  const req = pool.request().input('user', sql.NVarChar(100), mobileUserId);
  let filter = '';
  if (ids !== 'all') {
    if (ids.length === 0) return;
    filter = ` AND id IN (${ids.map((id, i) => {
      req.input(`n${i}`, sql.Int, id);
      return `@n${i}`;
    }).join(', ')})`;
  }
  await req.query(`UPDATE fc_mobile_notifications SET read_at = GETDATE()
                   WHERE mobile_user_id = @user AND read_at IS NULL${filter}`);
}

/**
 * Store one notification. Returns its id, or null when the same dedupe key
 * was stored for this user in the last DEDUPE_MINUTES (a double-pressed
 * Assign, or a re-dispatch of the same visit) — the caller then skips push.
 */
export async function insertNotification(mobileUserId: string, n: NewNotification): Promise<number | null> {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('kind', sql.VarChar(32), n.kind)
    .input('title', sql.NVarChar(200), n.title.slice(0, 200))
    .input('body', sql.NVarChar(500), n.body ? n.body.slice(0, 500) : null)
    .input('url', sql.NVarChar(500), n.url ?? null)
    .input('dedupe', sql.NVarChar(200), n.dedupeKey ?? null)
    .query<{ id: number }>(`
      IF @dedupe IS NOT NULL AND EXISTS (
        SELECT 1 FROM fc_mobile_notifications
        WHERE mobile_user_id = @user AND dedupe_key = @dedupe
          AND created_at > DATEADD(MINUTE, -${DEDUPE_MINUTES}, GETDATE())
      )
        SELECT CAST(NULL AS INT) AS id;
      ELSE
      BEGIN
        INSERT INTO fc_mobile_notifications (mobile_user_id, kind, title, body, url, dedupe_key)
        OUTPUT INSERTED.id
        VALUES (@user, @kind, @title, @body, @url, @dedupe);
      END
    `);
  return res.recordset[0]?.id ?? null;
}

const endpointHash = (endpoint: string) => crypto.createHash('sha256').update(endpoint).digest('hex');

/** Save (or move to this user) one browser's push subscription. */
export async function saveSubscription(
  mobileUserId: string,
  sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string | null },
): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('endpoint', sql.NVarChar(1000), sub.endpoint)
    .input('hash', sql.Char(64), endpointHash(sub.endpoint))
    .input('p256dh', sql.NVarChar(200), sub.p256dh)
    .input('auth', sql.NVarChar(100), sub.auth)
    .input('ua', sql.NVarChar(300), sub.userAgent ? sub.userAgent.slice(0, 300) : null)
    .query(`
      MERGE fc_mobile_push_subscriptions WITH (HOLDLOCK) AS t
      USING (SELECT @hash AS endpoint_hash) AS s ON t.endpoint_hash = s.endpoint_hash
      WHEN MATCHED THEN UPDATE SET mobile_user_id = @user, endpoint = @endpoint, p256dh = @p256dh, auth = @auth, user_agent = @ua
      WHEN NOT MATCHED THEN INSERT (mobile_user_id, endpoint, endpoint_hash, p256dh, auth, user_agent)
        VALUES (@user, @endpoint, @hash, @p256dh, @auth, @ua);
    `);
}

/** Remove one subscription. With a user id, only if it is that user's. */
export async function deleteSubscription(endpoint: string, mobileUserId?: string): Promise<void> {
  const pool = await getPool();
  const req = pool.request().input('hash', sql.Char(64), endpointHash(endpoint));
  if (mobileUserId) req.input('user', sql.NVarChar(100), mobileUserId);
  await req.query(`DELETE FROM fc_mobile_push_subscriptions WHERE endpoint_hash = @hash${mobileUserId ? ' AND mobile_user_id = @user' : ''}`);
}

export async function listSubscriptions(mobileUserId: string): Promise<PushSubscriptionRow[]> {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('user', sql.NVarChar(100), mobileUserId)
    .query<PushSubscriptionRow>('SELECT id, endpoint, p256dh, auth FROM fc_mobile_push_subscriptions WHERE mobile_user_id = @user');
  return res.recordset;
}

export async function hasSubscription(mobileUserId: string, endpoint: string): Promise<boolean> {
  const pool = await getReadPool();
  const res = await pool
    .request()
    .input('user', sql.NVarChar(100), mobileUserId)
    .input('hash', sql.Char(64), endpointHash(endpoint))
    .query('SELECT 1 AS ok FROM fc_mobile_push_subscriptions WHERE endpoint_hash = @hash AND mobile_user_id = @user');
  return res.recordset.length > 0;
}

export async function markDelivered(id: number): Promise<void> {
  const pool = await getPool();
  await pool.request().input('id', sql.Int, id)
    .query('UPDATE fc_mobile_push_subscriptions SET last_success_at = GETDATE() WHERE id = @id');
}
