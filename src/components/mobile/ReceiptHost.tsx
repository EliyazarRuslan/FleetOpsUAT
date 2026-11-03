'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { deriveReceiptView, trackedIds, type CompletionReceipt as Receipt } from '@/lib/mobile/receipt';
import { dismissReceipt, useCompletionReceipt } from '@/lib/mobile/receiptStore';
import { useNow } from '@/lib/mobile/useNow';
import { useReducedMotion } from '@/lib/mobile/useReducedMotion';
import CompletionReceipt from './kit/CompletionReceipt';

/** Light tap on a fully received outcome only — never pending or failed. */
const CONFIRM_VIBRATE_MS = 12;

/**
 * Shows the completion receipt a form stashed with `showReceipt`, on the
 * screen the form navigated to (or stayed on). Mounted once in
 * `(app)/layout.tsx` beside `FlashToast`. Leaving that screen drops it.
 */
export default function ReceiptHost() {
  const receipt = useCompletionReceipt();
  const pathname = usePathname();
  if (!receipt) return null;
  return <ReceiptOnScreen key={receipt.submittedAt} receipt={receipt} pathname={pathname} />;
}

/** True while on the receipt's screen; dismisses it once the runner has been there and moved on. */
function useReceiptPlacement(receipt: Receipt, pathname: string): boolean {
  const onScreen = pathname === receipt.showOn;
  const [arrived, setArrived] = useState(onScreen);
  if (onScreen && !arrived) setArrived(true);
  const left = arrived && !onScreen;
  useEffect(() => {
    if (left) dismissReceipt();
  }, [left]);
  return onScreen;
}

function ReceiptOnScreen({ receipt, pathname }: { receipt: Receipt; pathname: string }) {
  const onScreen = useReceiptPlacement(receipt, pathname);
  if (!onScreen) return null;
  return <LiveReceipt receipt={receipt} />;
}

/** Ids of this receipt's queued writes seen so far — a drained one then counts as received. */
function useSeenIds(ids: readonly string[]): ReadonlySet<string> {
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(ids));
  const fresh = ids.filter((id) => !seen.has(id));
  if (fresh.length > 0) setSeen(new Set([...seen, ...fresh]));
  return seen;
}

function LiveReceipt({ receipt }: { receipt: Receipt }) {
  const { items } = useOfflineQueue();
  const now = useNow();
  const reducedMotion = useReducedMotion();
  const seen = useSeenIds(trackedIds(receipt, items));
  const view = deriveReceiptView(receipt, { items, seen, now });
  const { confirmed } = view;

  useEffect(() => {
    if (!confirmed || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      navigator.vibrate(CONFIRM_VIBRATE_MS);
    } catch {
      // Haptics are optional — a refusing device changes nothing.
    }
  }, [confirmed]);

  return <CompletionReceipt title={receipt.title} view={view} reducedMotion={reducedMotion} onDismiss={dismissReceipt} />;
}
