'use client';

import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import { setIconBadge } from '@/lib/mobile/pushClient';
import { NOTIFICATIONS_PATH, NOTIFICATIONS_QUERY_KEY, type NotificationsDto } from './notificationModel';

/** Bell poll while a screen is open; a push also refreshes it at once. */
const POLL_MS = 60_000;

export function useNotifications() {
  const queryClient = useQueryClient();
  const query = useQuery<NotificationsDto>({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: ({ signal }) => mobileApi.get<NotificationsDto>(NOTIFICATIONS_PATH, signal),
    refetchInterval: POLL_MS,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
  });

  // A push that lands while the app is open refreshes the bell straight away
  // (public/sw-push-handlers.js posts `fleetops:notification`).
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === 'fleetops:notification') {
        void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [queryClient]);

  const unread = query.data?.unread ?? 0;
  useEffect(() => {
    if (query.data) setIconBadge(unread);
  }, [query.data, unread]);

  return query;
}

/** Mark alerts read (the given ids, or all) and update the bell optimistically. */
export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids?: number[]) => mobileApi.post('/api/mobile/notifications/read', ids ? { ids } : {}),
    onMutate: async (ids?: number[]) => {
      await queryClient.cancelQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
      const previous = queryClient.getQueryData<NotificationsDto>(NOTIFICATIONS_QUERY_KEY);
      if (previous) {
        const now = new Date().toISOString();
        const hit = (n: NotificationsDto['items'][number]) => !n.readAt && (!ids || ids.includes(n.id));
        const newlyRead = previous.items.filter(hit).length;
        queryClient.setQueryData<NotificationsDto>(NOTIFICATIONS_QUERY_KEY, {
          ...previous,
          items: previous.items.map((n) => (hit(n) ? { ...n, readAt: now } : n)),
          // "Mark all" clears alerts beyond the listed 30 too.
          unread: ids ? Math.max(0, previous.unread - newlyRead) : 0,
        });
      }
      return { previous };
    },
    onError: (err, _ids, ctx) => {
      console.error('[notifications] mark read failed:', err);
      if (ctx?.previous) queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, ctx.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY }),
  });
}
