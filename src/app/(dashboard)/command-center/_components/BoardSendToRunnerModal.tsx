'use client';

import { useQueryClient } from '@tanstack/react-query';
import SendToRunnerModal from '@/components/command-center/SendToRunnerModal';
import type { DetailingResponse, SendTarget } from '../_lib/types';
import { TIMED_SLOT_META } from '../_lib/constants';
import { normalizeWorkshopScopes, withPairSeqs } from '../_lib/workshopScopes';

interface BoardSendToRunnerModalProps {
  target: SendTarget;
  /** Board query key parts — the write-back re-reads the live board cache. */
  date: string;
  picFilter: string;
  search: string;
  handleSave: (id: string, key: string, value: string) => void;
  onClose: () => void;
}

/**
 * CCR/SRT handoff launched from a board row. Wraps the shared SendToRunnerModal
 * with the write-back that pins the assignment to the workshop pair it was
 * launched from.
 */
export default function BoardSendToRunnerModal({
  target,
  date,
  picFilter,
  search,
  handleSave,
  onClose,
}: BoardSendToRunnerModalProps) {
  const queryClient = useQueryClient();
  const { job: sj, timeSlot: ts, scope, pairIndex, currentCcr } = target;
  const slotLabel = TIMED_SLOT_META.find((m) => m.key === ts)?.label ?? ts;
  const pairSeq =
    pairIndex != null
      ? withPairSeqs(normalizeWorkshopScopes(sj.workshopScopes))[pairIndex]?.seq ?? null
      : null;
  const sendJobType =
    ts === 'BREAKDOWN' && (pairSeq == null || pairSeq <= 1) ? 'BREAKDOWN' : 'DETAILING';

  const assignPair = (runnerName: string, runnerEmail: string | null) => {
    if (pairIndex == null) return;
    // Re-read the job from the live query cache — the modal can sit
    // open past a background refetch, and writing back from the
    // open-time snapshot would silently drop interim edits.
    const live = queryClient.getQueryData<DetailingResponse>(['detailing', date, picFilter, search]);
    const liveJob = live
      ? [...Object.values(live.data.slots).flat(), ...(live.data.returned ?? [])].find((x) => x.id === sj.id)
      : undefined;
    const pairs = normalizeWorkshopScopes((liveJob ?? sj).workshopScopes).map((p) => ({ ...p }));
    const idx =
      pairSeq != null ? pairs.findIndex((p) => p.seq === pairSeq) : pairIndex;
    const base = idx >= 0 ? pairs[idx] : undefined;
    if (!base) return;
    // Fresh assignment resets the pair's live state — a new CCR has
    // neither failed nor completed anything yet. History (failures)
    // is the only thing carried over.
    pairs[idx] = {
      workshop: base.workshop,
      scope: base.scope,
      // Visit number stays with the pair — it moves to the front of
      // the array below, and mobile numbers `{jobRef}-NN` from this,
      // not from the position.
      ...(base.seq ? { seq: base.seq } : {}),
      ccr: runnerName,
      ...(runnerEmail ? { ccrEmail: runnerEmail } : {}),
      ...(base.failures?.length ? { failures: base.failures } : {}),
      // Visit dispatch stamp — feeds the scope progress panel.
      dispatchedAt: new Date().toISOString(),
    };
    const [assigned] = pairs.splice(idx, 1);
    pairs.unshift(assigned);
    handleSave(sj.id, 'workshopScopes', JSON.stringify(pairs));
  };

  return (
    <SendToRunnerModal
      jobId={sj.id}
      jobType={sendJobType}
      vehicleNumber={sj.vehicleNumber}
      defaultName={currentCcr || sj.pickUpBy || sj.jobPic}
      defaultPhone={sj.contactNumber}
      defaultTimeSlot={slotLabel}
      defaultAddress={sj.address}
      company={sj.company}
      jobScope={scope ?? sj.jobScope}
      pairSeq={pairSeq}
      onClose={onClose}
      onAssigned={assignPair}
    />
  );
}
