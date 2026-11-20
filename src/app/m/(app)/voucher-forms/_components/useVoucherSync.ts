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
  /**
   * Resolves `'queued'` when the sign was parked on the phone; throws when it was refused.
   * `conditionIds`: the pre-open's condition ids (scopes the queued photos its sign waits for).
   */
  confirmSignature: (slotKey: string, name: string, blob: Blob, conditionIds?: readonly string[]) => Promise<'signed' | 'queued'>;
  /** Issue the PDF after a sign: live when online, else queued behind that sign. */
  issueAfterSign: (slotKeys: string[]) => Promise<IssueAfterSign>;
  /** Issue the PDF once for the signatures already on the server (footer "Issue PDF"). */
  generate: () => Promise<GenerateResult>;
}

export interface IssueAfterSign {
  status: 'generated' | 'queued';
  final: boolean;
}

/**
 * The editor's view of offline signing (Task 2.3): signatures still in the
 * queue count as signed for gating/staging, each sign is followed by an issue
 * (queued behind it when the sign was queued), and the record is refetched
 * once this voucher's queue drains.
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

  // The sign this screen just parked, so the issue that follows waits behind it
  // (the queue poll and `justQueued` only show it on a later render).
  const lastQueuedSign = useRef<string | null>(null);

  async function confirmSignature(slotKey: string, name: string, blob: Blob, conditionIds?: readonly string[]): Promise<'signed' | 'queued'> {
    const result = await signVoucherSlot({
      voucherId, slotKey, name, blob, voucherType: form?.voucherType, ...(conditionIds ? { conditionIds } : {}),
    });
    if (result.status === 'signed') {
      lastQueuedSign.current = null;
      await refetch();
      return 'signed';
    }
    lastQueuedSign.current = result.queueId;
    setJustQueued((prev) => [...prev, { slotKey, name, queueId: result.queueId, seenItems: items }]);
    return 'queued';
  }

  /** Newest sign of this voucher still on the phone — an issue must replay after it. */
  const pendingSign = () => lastQueuedSign.current ?? fresh.at(-1)?.queueId ?? queue.lastSignQueueId;

  async function issue(expectSlots: string[]): Promise<GenerateResult> {
    const waitFor = pendingSign();
    lastQueuedSign.current = null;
    const result = await generateOrQueue(voucherId, waitFor, expectSlots, form?.voucherType);
    if (result.status === 'generated') await refetch();
    return result;
  }

  async function issueAfterSign(slotKeys: string[]): Promise<IssueAfterSign> {
    const result = await issue(slotKeys);
    return { status: result.status, final: result.status === 'generated' && result.final };
  }

  return {
    online, signatures, pendingSlots, waiting,
    generateQueued: queue.generateQueued,
    confirmSignature, issueAfterSign, generate: () => issue([]),
  };
}
