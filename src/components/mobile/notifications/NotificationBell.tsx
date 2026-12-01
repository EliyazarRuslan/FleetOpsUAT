'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Dialog from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';
import AlertsCard from './AlertsCard';
import { badgeText, timeAgo, type NotificationItem } from './notificationModel';
import { useMarkRead, useNotifications } from './useNotifications';

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
    </svg>
  );
}

function JobIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
    </svg>
  );
}

function NotificationRow({ n, onOpen }: { n: NotificationItem; onOpen: (n: NotificationItem) => void }) {
  const unread = !n.readAt;
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(n)}
        className={cn(
          'interactive flex w-full items-start gap-3 rounded-mobile-card border px-3 py-3 text-left',
          unread ? 'notif-row-unread' : 'border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)]',
        )}
      >
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', unread ? 'notif-row-icon-unread' : 'bg-[var(--color-muted-bg)] text-neutral-500')}>
          <JobIcon />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-mobile-body text-charcoal', unread ? 'font-semibold' : 'font-medium')}>{n.title}</span>
          {n.body && <span className="block text-mobile-support text-neutral-600">{n.body}</span>}
          <span className="mt-0.5 block text-mobile-label text-neutral-500">{timeAgo(n.createdAt)}</span>
        </span>
        {unread && <span className="notif-dot mt-2 size-2.5 shrink-0 rounded-full" aria-label="New" />}
      </button>
    </li>
  );
}

/**
 * The bell in a screen's header: unread badge (rings when a new alert lands),
 * tap → sheet with the job-alerts switch and the latest alerts. Tapping an
 * alert opens its job.
 */
export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data } = useNotifications();
  const markRead = useMarkRead();
  const unread = data?.unread ?? 0;

  // Ring once each time the unread count goes up (not on first load).
  const lastUnread = useRef<number | null>(null);
  const [ringKey, setRingKey] = useState(0);
  useEffect(() => {
    if (data === undefined) return;
    if (lastUnread.current !== null && unread > lastUnread.current) setRingKey((k) => k + 1);
    lastUnread.current = unread;
  }, [data, unread]);

  const badge = badgeText(unread);
  const items = data?.items ?? [];

  const openItem = (n: NotificationItem) => {
    if (!n.readAt) markRead.mutate([n.id]);
    setOpen(false);
    if (n.url?.startsWith('/m')) router.push(n.url);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={badge ? `Notifications, ${unread} new` : 'Notifications'}
        className="interactive relative grid size-11 shrink-0 place-items-center rounded-mobile-control text-charcoal hover:bg-[var(--color-muted-bg)]"
      >
        <span key={ringKey} className={cn('grid place-items-center', ringKey > 0 && 'bell-ring')}><BellIcon /></span>
        {badge && (
          <span key={`b${ringKey}`} className="notif-badge absolute right-1 top-1 grid min-w-5 place-items-center rounded-full px-1 text-[0.6875rem] font-bold leading-5">
            {badge}
          </span>
        )}
      </button>

      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        variant="sheet-bottom"
        ariaLabel="Notifications"
        header={
          <div className="flex items-center justify-between gap-3">
            <p className="text-base font-semibold text-neutral-900">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={() => markRead.mutate(undefined)} className="interactive min-h-11 px-2 text-mobile-support font-semibold text-[var(--color-primary-accessible)]">
                Mark all read
              </button>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-4 px-4 py-4">
          <AlertsCard
            serverConfigured={data?.push.configured ?? false}
            publicKey={data?.push.publicKey ?? null}
            onNavigate={() => setOpen(false)}
          />

          {items.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-mobile-body font-semibold text-charcoal">No alerts yet</p>
              <p className="text-mobile-support text-neutral-600">When a job is assigned to you, it shows up here.</p>
            </div>
          ) : (
            <ul className="flex flex-col gap-2" aria-label="Latest alerts">
              {items.map((n) => <NotificationRow key={n.id} n={n} onOpen={openItem} />)}
            </ul>
          )}

          <Link
            href="/m/help"
            onClick={() => setOpen(false)}
            className="interactive mx-auto inline-flex min-h-11 items-center text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline underline-offset-4"
          >
            Help &amp; guides
          </Link>
        </div>
      </Dialog>
    </>
  );
}
