'use client';

import { useEffect, useRef, useState } from 'react';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { QueuedItem } from '@/lib/offline/queue';
import type { VehicleVoucherForm, VoucherSignature } from '@/lib/vehicleVouchers/types';
import { generateOrQueue, signVoucherSlot, voucherQueueState, type GenerateResult } from './voucherOfflineSign';

/** A sign this screen just queued, shown until the queue poll (≤ 5 s) reflects it. */
interface JustQueued {
  slotKey: string;
  name: string;
  queueId: string;
  /** The queue snapshot current when it was queued — stale once a newer poll lands. */
  seenItems: readonly QueuedItem[];
}

export interface VoucherSyncState {
  online: boolean;
  /** Server signatures plus the ones still syncing (url '' — render as pending). */
  signatures: VoucherSignature[];
  pendingSlots: ReadonlySet<string>;
  /** Queued writes of this voucher still to sync. */
  waiting: number;
  generateQueued: boolean;
  /** `conditionIds`: the pre-open's condition ids (scopes the queued photos its sign waits for). */
  confirmSignature: (slotKey: string, name: string, blob: Blob, conditionIds?: readonly string[]) => Promise<void>;
  generate: () => Promise<GenerateResult>;
}

/**
 * The editor's view of offline signing (Task 2.3): signatures still in the
 * queue count as signed for gating/staging, issue can be queued behind them,
 * and the record is refetched once this voucher's queue drains.
 */
export function useVoucherSync(
  form: VehicleVoucherForm | undefined,
  voucherId: string,
  refetch: () => Promise<unknown>,
): VoucherSyncState {
  const { items, online } = useOfflineQueue();
  const [justQueued, setJustQueued] = useState<JustQueued[]>([]);
  const queue = voucherQueueState(items, voucherId);

  const fresh = justQueued.filter((j) => j.seenItems === items);
  const pendingNames: Record<string, string> = { ...queue.pendingSignatures };
  for (const j of fresh) pendingNames[j.slotKey] = j.name;
  const serverSigned = new Set((form?.signatures ?? []).map((s) => s.slotKey));
  const pendingSlots = new Set(Object.keys(pendingNames).filter((k) => !serverSigned.has(k)));
  const signatures: VoucherSignature[] = [
    ...(form?.signatures ?? []),
    ...[...pendingSlots].map((slotKey) => ({ slotKey, name: pendingNames[slotKey], url: '', signedAt: '' })),
  ];
  const waiting = queue.waiting + fresh.length;

  // This voucher's queue drained → the server copy now holds what was synced.
  const prevWaiting = useRef(waiting);
  useEffect(() => {
    const drained = prevWaiting.current > 0 && waiting === 0;
    prevWaiting.current = waiting;
    if (drained) void refetch();
  }, [waiting, refetch]);

  async function confirmSignature(slotKey: string, name: string, blob: Blob, conditionIds?: readonly string[]) {
    const result = await signVoucherSlot({
      voucherId, slotKey, name, blob, voucherType: form?.voucherType, ...(conditionIds ? { conditionIds } : {}),
    });
    if (result.status === 'signed') {
      await refetch();
      return;
    }
    setJustQueued((prev) => [...prev, { slotKey, name, queueId: result.queueId, seenItems: items }]);
  }

  async function generate(): Promise<GenerateResult> {
    const lastSign = fresh.at(-1)?.queueId ?? queue.lastSignQueueId;
    const result = await generateOrQueue(voucherId, lastSign, form?.voucherType);
    if (result.status === 'generated') await refetch();
    return result;
  }

  return { online, signatures, pendingSlots, waiting, generateQueued: queue.generateQueued, confirmSignature, generate };
}
