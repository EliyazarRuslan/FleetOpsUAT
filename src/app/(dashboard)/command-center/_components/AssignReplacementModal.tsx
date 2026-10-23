'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import SearchInput from '@/components/ui/SearchInput';
import { modalTitle } from '@/components/ui/dialogClose';
import type { ReplacementReasonCode } from '@/lib/replacementReasons';
import { TAB_HINTS, type Candidate, type ChainInfo, type CoverMode, type SourceTab } from './assign-replacement/types';
import { useAssignReplacement, useCandidateSources, useCoverChain } from './assign-replacement/useAssignData';
import { CandidateList, ReasonPicker, SourceTabBar, SwapBanner } from './assign-replacement/AssignParts';
import ExtendCoverPanel from './assign-replacement/ExtendCoverPanel';
import AccidentHoldAlert from '@/components/accidents/hold/AccidentHoldAlert';
import AccidentHoldDialog from '@/components/accidents/hold/AccidentHoldDialog';
import { useHoldOverride } from '@/components/accidents/hold/useHoldOverride';
import type { AccidentHold } from '@/lib/accidents/bookingHold';
import { AccidentHoldError } from '@/lib/accidents/holdClient';

interface Props {
  sourceVehicleNumber: string;
  /** Exact detailing job the assign was launched from — pins the Command
   *  Center sync to that job (a vehicle can hold several open jobs). */
  detailingJobId?: string | null;
  /** Breakdown case this assign was launched from — stamped on the chain hop
   *  and defaults the reason to Breakdown. */
  breakdownCaseId?: string | null;
  /** Reason the surrounding screen already knows; the CCE can still change it. */
  defaultReason?: ReplacementReasonCode;
  onClose: () => void;
  /** Called with the assigned plate (plus model/location when known) after a
   *  successful assign (e.g. the SRT form / Create Job form fill their fields). */
  onAssigned?: (vehicle: string, details?: { makeModel: string | null; location: string | null }) => void;
}

/** The contract vehicle the new cover is for (the root when the target is itself a cover). */
function coverTarget(chain: ChainInfo | undefined, source: string): { plate: string; note?: string } {
  if (chain && chain.root !== chain.requested) {
    return {
      plate: chain.root,
      note: `${chain.requested} is a replacement itself — the new vehicle covers the contract vehicle ${chain.root}.`,
    };
  }
  return { plate: source };
}

function matchesSearch(v: Candidate, q: string): boolean {
  return [v.vehicle, v.makeModel, v.colour, v.tag, v.location, v.company].some((f) => (f ?? '').toLowerCase().includes(q));
}

function CandidateBrowser({ sources, assigning, blockedReason, onPick }: {
  sources: ReturnType<typeof useCandidateSources>;
  assigning: boolean;
  blockedReason: string | null;
  onPick: (row: Candidate) => void;
}) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<SourceTab>('pool');
  const { rows: sourceRows, loading, error } = sources;
  const q = search.trim().toLowerCase();
  const rows = q ? sourceRows[tab].filter((v) => matchesSearch(v, q)) : sourceRows[tab];
  const counts = Object.fromEntries(Object.entries(sourceRows).map(([k, v]) => [k, v.length])) as Record<SourceTab, number>;
  return (
    <>
        <SourceTabBar tab={tab} onTab={setTab} counts={counts} />
        <div className="border-b border-neutral-200 bg-neutral-50 px-5 py-3">
          <SearchInput
            inputSize="sm"
            aria-label="Search replacement vehicles"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch('')}
            placeholder="Search vehicle, model, colour, location, company"
          />
          <p className="mt-1.5 text-xs text-neutral-500">Showing {rows.length} {TAB_HINTS[tab]}</p>
        </div>
        <div className="max-h-[60vh] overflow-y-auto overscroll-contain">
          <CandidateList
            rows={rows}
            loading={loading[tab]}
            error={error[tab]}
            assigning={assigning}
            blockedReason={blockedReason}
            onAssign={onPick}
          />
        </div>
    </>
  );
}

export default function AssignReplacementModal({
  sourceVehicleNumber,
  detailingJobId,
  breakdownCaseId,
  defaultReason,
  onClose,
  onAssigned,
}: Props) {
  const sources = useCandidateSources();
  const chain = useCoverChain(sourceVehicleNumber);
  const isSwap = Boolean(chain?.activeCover);
  // A breakdown-case assign is a breakdown by definition; otherwise the caller's
  // hint wins, falling back to the commonest cause.
  const [reasonCode, setReasonCode] = useState<ReplacementReasonCode>(
    breakdownCaseId ? 'BREAKDOWN' : (defaultReason ?? 'BREAKDOWN'),
  );
  const [reasonNote, setReasonNote] = useState('');
  const [releasedStatus, setReleasedStatus] = useState('Workshop');
  // A candidate already on cover needs one more answer (also / move) before
  // the assign fires.
  const [pending, setPending] = useState<Candidate | null>(null);
  const [coverMode, setCoverMode] = useState<CoverMode>('extend');
  // Picking Other without saying why is the one thing the server rejects, so
  // block it here rather than round-tripping a 400.
  const noteMissing = reasonCode === 'OTHER' && reasonNote.trim().length === 0;
  // Booking guard: a picked vehicle on accident hold opens the override dialog
  // and stays flagged above the list until another pick goes through.
  const holdFlow = useHoldOverride();
  const [heldVehicle, setHeldVehicle] = useState<AccidentHold | null>(null);
  const onHold = (error: unknown, retry: (reason: string) => void): boolean => {
    if (error instanceof AccidentHoldError) setHeldVehicle(error.conflict.hold);
    return holdFlow.catchHold(error, retry);
  };

  const { assign, assigning } = useAssignReplacement({
    sourceVehicleNumber,
    detailingJobId,
    reasonPayload: {
      reasonCode,
      ...(reasonCode === 'OTHER' ? { reasonNote: reasonNote.trim() } : {}),
      ...(breakdownCaseId ? { breakdownCaseId } : {}),
    },
    isSwap,
    releasedStatus,
    onClose,
    onAssigned,
    onHold,
  });

  const onPick = (row: Candidate) => {
    if (row.coverLoad && row.coverLoad.roots.length > 0) setPending(row);
    else assign(row);
  };
  const target = coverTarget(chain, sourceVehicleNumber);

  return (
    <>
    <Modal
      open
      onClose={assigning ? () => {} : onClose}
      size="lg"
      padded={false}
      title={modalTitle('Assign replacement', target.plate)}
      description={target.note}
    >
      {isSwap && chain && (
        <SwapBanner chain={chain} releasedStatus={releasedStatus} onReleasedStatus={setReleasedStatus} />
      )}
      <ReasonPicker
        reasonCode={reasonCode}
        onReasonCode={setReasonCode}
        reasonNote={reasonNote}
        onReasonNote={setReasonNote}
        noteMissing={noteMissing}
        breakdownCaseId={breakdownCaseId}
      />
      <AccidentHoldAlert hold={heldVehicle} className="mx-5 mt-3 w-auto" />
      {pending ? (
        <ExtendCoverPanel
          candidate={pending}
          target={chain?.root ?? sourceVehicleNumber}
          coverMode={coverMode}
          onCoverMode={setCoverMode}
          releasedStatus={releasedStatus}
          onReleasedStatus={setReleasedStatus}
          onConfirm={() => assign(pending, coverMode)}
          onCancel={() => setPending(null)}
          busy={assigning}
        />
      ) : (
        <CandidateBrowser
          sources={sources}
          assigning={assigning}
          blockedReason={noteMissing ? 'Describe the reason before assigning' : null}
          onPick={onPick}
        />
      )}
    </Modal>
    <AccidentHoldDialog state={holdFlow.dialog} loading={assigning} />
    </>
  );
}
