'use client';

// Loads what the voucher's condition blocks start from: GET /conditions
// (saved condition, baseline, lock), GET /prefill (plate, model, diagram,
// readings) and each section's unsynced phone draft. A 404 (flag off on the
// server, or the endpoint not deployed yet) reads as "nothing yet" — the
// blocks still open for manual entry.
import { useQuery } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { listQueued } from '@/lib/offline/queue';
import { walkaroundSetEnabledInBrowserBundle } from '@/lib/preopen/walkaroundFlag';
import { loadConditionDraft } from '@/lib/offline/vehicleCondition';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { ConditionsSection, LocalDraft, PrefillSection } from './conditionApi';
import { loadReadingsConfirm, type StoredConfirm } from './readingsConfirm';
import { queuedWalkaroundShots, type QueuedWalkaroundShot } from './useWalkaroundPhotos';

async function orEmpty<T>(load: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (err instanceof MobileApiError && err.status === 404) return empty;
    throw err;
  }
}

export const conditionsQueryKey = (voucherId: string) => ['mobile-voucher-conditions', voucherId] as const;
export const prefillQueryKey = (voucherId: string) => ['mobile-voucher-prefill', voucherId] as const;
/** Every phone-drafts read of a voucher starts with this (the full key adds the section keys). */
export const draftsQueryPrefix = (voucherId: string) => ['mobile-voucher-condition-drafts', voucherId] as const;

/** GET /prefill sections. Never fatal: a failure reads as no prefill (the CCR types it in). */
export async function fetchPrefillSections(voucherId: string): Promise<PrefillSection[]> {
  try {
    return (await mobileApi.get<{ sections: PrefillSection[] }>(`/api/mobile/voucher-forms/${voucherId}/prefill`)).sections;
  } catch (err) {
    if (!(err instanceof MobileApiError && err.status === 404)) console.error('[vehicle-condition] prefill failed', err);
    return [];
  }
}

export interface VoucherConditions {
  enabled: boolean;
  loading: boolean;
  error: boolean;
  /** The conditions read waits for a connection (offline, nothing read yet or a refetch held). */
  paused?: boolean;
  conditions: ReadonlyMap<string, ConditionsSection>;
  prefill: ReadonlyMap<string, PrefillSection>;
  drafts: ReadonlyMap<string, LocalDraft>;
  /** "Confirm readings" kept on the phone, per section. */
  confirms: ReadonlyMap<string, StoredConfirm>;
  /** Walk-around set (damage billing or pre-open): shots still in the offline queue, per condition id. */
  walkaroundQueued?: ReadonlyMap<string, readonly QueuedWalkaroundShot[]>;
  /** Re-reads GET /conditions — called once a condition save reached the server, so later stages see it this session. */
  refresh?: () => void;
}

/** Walk-around uploads still on the phone (walk-around set on only). Never fatal: an unreadable queue = none. */
async function loadQueuedWalkaround(): Promise<QueuedWalkaroundShot[]> {
  if (!walkaroundSetEnabledInBrowserBundle()) return [];
  try {
    return queuedWalkaroundShots(await listQueued());
  } catch (err) {
    console.error('[vehicle-condition] could not read queued walk-around shots', err);
    return [];
  }
}

function byCondition(shots: readonly QueuedWalkaroundShot[]): Map<string, QueuedWalkaroundShot[]> {
  const out = new Map<string, QueuedWalkaroundShot[]>();
  for (const s of shots) out.set(s.conditionId, [...(out.get(s.conditionId) ?? []), s]);
  return out;
}

export function conditionSectionKeys(template: VoucherTemplate | null): string[] {
  return (template?.sections ?? []).filter((s) => s.condition).map((s) => s.key);
}

export function useVoucherConditions(voucherId: string, template: VoucherTemplate | null): VoucherConditions {
  const keys = conditionSectionKeys(template);
  const enabled = conditionEnabled() && keys.length > 0 && voucherId !== '';

  const conditions = useQuery({
    queryKey: conditionsQueryKey(voucherId),
    enabled,
    queryFn: () =>
      orEmpty(
        async () => (await mobileApi.get<{ sections: ConditionsSection[] }>(`/api/mobile/voucher-forms/${voucherId}/conditions`)).sections,
        [] as ConditionsSection[],
      ),
  });
  const { refetch: refetchConditions } = conditions;
  const prefill = useQuery({
    queryKey: prefillQueryKey(voucherId),
    enabled,
    queryFn: () => fetchPrefillSections(voucherId),
  });
  const drafts = useQuery({
    queryKey: [...draftsQueryPrefix(voucherId), keys.join(',')],
    enabled,
    staleTime: Infinity,
    queryFn: async () => {
      const [found, walkaround] = await Promise.all([
        Promise.all(keys.map(async (k) => ({ key: k, draft: await loadConditionDraft(voucherId, k), confirm: await loadReadingsConfirm(voucherId, k) }))),
        loadQueuedWalkaround(),
      ]);
      return {
        walkaround,
        drafts: found.flatMap((e): [string, LocalDraft][] => (e.draft ? [[e.key, e.draft]] : [])),
        confirms: found.flatMap((e): [string, StoredConfirm][] => (e.confirm ? [[e.key, e.confirm]] : [])),
      };
    },
  });

  return {
    enabled,
    loading: enabled && (conditions.isLoading || prefill.isLoading || drafts.isLoading),
    error: Boolean(conditions.error),
    paused: enabled && conditions.isPaused,
    conditions: new Map((conditions.data ?? []).map((s) => [s.sectionKey, s])),
    prefill: new Map((prefill.data ?? []).map((s) => [s.sectionKey, s])),
    drafts: new Map(drafts.data?.drafts ?? []),
    confirms: new Map(drafts.data?.confirms ?? []),
    walkaroundQueued: byCondition(drafts.data?.walkaround ?? []),
    refresh: () => void refetchConditions(),
  };
}
