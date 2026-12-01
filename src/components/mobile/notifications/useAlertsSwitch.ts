'use client';

import { useState, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import {
  alertsOnForThisPhone,
  currentReadiness,
  disableAlerts,
  enableAlerts,
  type PushReadiness,
} from '@/lib/mobile/pushClient';
import { NOTIFICATIONS_QUERY_KEY } from './notificationModel';

const SWITCH_KEY = ['mobile-push-on'] as const;

// Readiness depends on browser APIs only; read it on the client, 'unsupported' on the server.
const noSubscribe = () => () => undefined;

function failureMessage(err: unknown): string {
  if (err instanceof MobileApiError) return err.message;
  console.error('[alerts] switch failed:', err);
  return 'Could not change job alerts on this phone. Try again.';
}

/** Turn job alerts on/off for this phone, and send a test alert. */
export function useAlertsSwitch(publicKey: string | null) {
  const queryClient = useQueryClient();
  const readiness = useSyncExternalStore<PushReadiness>(noSubscribe, currentReadiness, () => 'unsupported');
  const [readinessOverride, setReadinessOverride] = useState<PushReadiness | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const onQuery = useQuery<boolean>({
    queryKey: SWITCH_KEY,
    queryFn: alertsOnForThisPhone,
    enabled: readiness === 'ready',
    staleTime: 60_000,
  });

  const test = useMutation({
    mutationFn: () => mobileApi.post<{ stored: boolean; pushed: number }>('/api/mobile/push/test'),
    onSuccess: (res) => {
      setMessage(res.pushed > 0
        ? 'Test alert sent — check your phone’s notifications.'
        : 'Saved in your bell, but no phone received it. Turn alerts off and on again.');
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
    onError: (err) => setMessage(failureMessage(err)),
  });

  const enable = useMutation({
    mutationFn: async () => {
      if (!publicKey) throw new Error('No push key');
      return enableAlerts(publicKey);
    },
    onMutate: () => setMessage(null),
    onSuccess: (outcome) => {
      if (outcome === 'denied') {
        setReadinessOverride('blocked');
        return;
      }
      if (outcome === 'dismissed') {
        setMessage('No problem — tap again when you are ready.');
        return;
      }
      queryClient.setQueryData(SWITCH_KEY, true);
      test.mutate(); // the "it works" moment
    },
    onError: (err) => setMessage(failureMessage(err)),
  });

  const disable = useMutation({
    mutationFn: disableAlerts,
    onMutate: () => setMessage(null),
    onSuccess: () => {
      queryClient.setQueryData(SWITCH_KEY, false);
      setMessage('Job alerts are off for this phone. Jobs still show in the bell.');
    },
    onError: (err) => setMessage(failureMessage(err)),
  });

  return {
    readiness: readinessOverride ?? readiness,
    on: onQuery.data === true,
    checking: onQuery.isLoading && readiness === 'ready',
    enable: () => enable.mutate(),
    disable: () => disable.mutate(),
    sendTest: () => test.mutate(),
    busy: enable.isPending || disable.isPending,
    testing: test.isPending,
    message,
  };
}
