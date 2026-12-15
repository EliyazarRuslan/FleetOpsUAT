import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { focusManager, type QueryClient } from '@tanstack/react-query';
import type { DetailingCard } from '@/lib/mobile/types';
import type { FormState } from '../_components/types';
import { loadDetailingCard } from './loadDetailingCard';

type Agreement = Pick<DetailingCard, 'agreementNo' | 'agreementStatus'>;

function merge<T extends Agreement>(current: T, { agreementNo, agreementStatus }: Agreement): T {
  return current.agreementNo === agreementNo && current.agreementStatus === agreementStatus
    ? current : { ...current, agreementNo, agreementStatus };
}

export function useLiveAgreement(
  client: QueryClient, id: string, online: boolean,
  setCard: Dispatch<SetStateAction<DetailingCard | null>>, setForm: Dispatch<SetStateAction<FormState>>,
) {
  const wasOnline = useRef(online);
  useEffect(() => {
    const reconnect = !wasOnline.current && online;
    wasOnline.current = online;
    if (!online || !id) return;
    let active: AbortController | undefined;
    function cancel() {
      active?.abort();
      active = undefined;
    }
    async function refresh() {
      if (active || !focusManager.isFocused() || !navigator.onLine) return;
      const controller = new AbortController();
      active = controller;
      try {
        const { card } = await loadDetailingCard(client, id, controller.signal);
        if (controller.signal.aborted || card?.id !== id) return;
        setCard(prev => prev?.id === id ? merge(prev, card) : prev);
        setForm(prev => prev.detailingJobId === id ? merge(prev, card) : prev);
      } catch (error) {
        if (!controller.signal.aborted) console.error('[detailing] agreement refresh failed:', error);
      } finally {
        if (active === controller) active = undefined;
      }
    }
    if (reconnect) void refresh();
    const unsubscribe = focusManager.subscribe(visible => {
      if (visible) void refresh();
      else cancel();
    });
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(refresh, 60000);
    return () => {
      cancel();
      unsubscribe();
      window.removeEventListener('focus', refresh);
      window.clearInterval(timer);
    };
  }, [client, id, online, setCard, setForm]);
}
