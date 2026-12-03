'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import StatusBadge from '@/components/ui/StatusBadge';
import RecordSection from '@/components/ui/record/RecordSection';
import { useDebounced } from '@/hooks/useDebounced';
import { statusLabel } from '@/lib/status/statusTone';
import {
  SAME_TRIP_UNAVAILABLE,
  useJobSameTrip,
  useLinkSameTrip,
  useSameTripCandidates,
  useUnlinkSameTrip,
  type LinkCandidate,
  type RetroResult,
  type TripView,
} from '../../_lib/useSameTrip';
import { retroNotices, sameTripClaimLine } from './sameTripText';

type Member = TripView['members'][number];

const EMPTY_TEXT = 'Not linked. Link jobs that are one trip (e.g. Open Rental + Close Rental at the same customer) so the CCR is paid once.';
const LINK_CONFIRM_TEXT = 'Pays once: the first visit of the trip pays $2 and counts as a Job; the others pay $0.';
const UNLINK_CONFIRM_TEXT = 'Unlink this job? Claims already set to $0 stay $0 — amend by hand if needed.';

const whenOf = (date: string | null, slot?: string | null) => [date, slot].filter(Boolean).join(' ');

/**
 * Same trip — jobs that are one physical trip pay the CCR's $2 once. Office
 * (incentives:ccr-amend) links and unlinks; everyone else reads. Renders
 * nothing while loading or when the feature is not set up on this database.
 */
export default function SameTripCard({ jobId }: { jobId: string }) {
  const { data, isError, error } = useJobSameTrip(jobId);
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState<RetroResult | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<string | null>(null);

  if (isError) return <LoadError error={error} />;
  if (!data || data === SAME_TRIP_UNAVAILABLE) return null;

  const others = data.members.filter((m) => !m.isSelf);
  const self = data.members.find((m) => m.isSelf);
  const linked = data.tripId !== null && others.length > 0;
  const canEdit = data.canEdit;

  return (
    <RecordSection
      title="Same trip"
      headerAction={canEdit && linked && !picking
        ? <LinkedActions onLink={() => setPicking(true)} onUnlinkThis={() => setUnlinkTarget(jobId)} />
        : undefined}
    >
      <div className="space-y-3">
        {notice && <RetroNotice retro={notice} />}
        {linked
          ? <LinkedMembers others={others} self={self} canEdit={canEdit} onUnlink={setUnlinkTarget} />
          : <p className="text-sm text-neutral-500">{EMPTY_TEXT}</p>}
        {canEdit && !linked && !picking && (
          <Button variant="command" size="dense" onClick={() => setPicking(true)}>Link job</Button>
        )}
        {canEdit && picking && (
          <LinkPicker jobId={jobId} onClose={() => setPicking(false)} onLinked={(retro) => { setNotice(retro); setPicking(false); }} />
        )}
      </div>
      <UnlinkConfirm target={unlinkTarget} onDone={() => setUnlinkTarget(null)} onUnlinked={() => setNotice(null)} />
    </RecordSection>
  );
}

function LoadError({ error }: { error: unknown }) {
  return (
    <RecordSection title="Same trip">
      <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{error instanceof Error ? error.message : 'Could not load the same trip.'}</p>
    </RecordSection>
  );
}

/** Confirm, then DELETE on the chosen member's id (this job or another member). */
function UnlinkConfirm({ target, onDone, onUnlinked }: { target: string | null; onDone: () => void; onUnlinked: () => void }) {
  const unlink = useUnlinkSameTrip();
  return (
    <>
      <ConfirmDialog
        open={target !== null}
        onClose={onDone}
        onConfirm={() => {
          if (target) unlink.mutate(target, { onSettled: onDone, onSuccess: onUnlinked });
        }}
        loading={unlink.isPending}
        variant="warning"
        title="Unlink from same trip?"
        description={UNLINK_CONFIRM_TEXT}
        confirmLabel="Unlink"
        cancelLabel="Keep linked"
      />
      {unlink.isError && <p role="alert" className="mt-3 text-sm text-[var(--status-danger-fg)]">{unlink.error.message}</p>}
    </>
  );
}

function LinkedActions({ onLink, onUnlinkThis }: { onLink: () => void; onUnlinkThis: () => void }) {
  return (
    <div className="flex gap-2">
      <Button variant="command" size="dense" onClick={onLink}>Link job</Button>
      <Button variant="ghost" size="dense" onClick={onUnlinkThis} aria-label="Unlink this job from its trip">Unlink this job</Button>
    </div>
  );
}

function LinkedMembers({ others, self, canEdit, onUnlink }: { others: Member[]; self: Member | undefined; canEdit: boolean; onUnlink: (jobId: string) => void }) {
  return (
    <>
      <ul className="divide-y divide-[var(--color-warm-border)] rounded-lg border border-[var(--color-warm-border)]">
        {others.map((m) => (
          <MemberRow key={m.jobId} member={m} canEdit={canEdit} onUnlink={() => onUnlink(m.jobId)} />
        ))}
      </ul>
      {self && <SelfClaims member={self} />}
    </>
  );
}

function MemberRow({ member: m, canEdit, onUnlink }: { member: Member; canEdit: boolean; onUnlink: () => void }) {
  const plate = m.vehicleNumber ?? '—';
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
          <span className="font-semibold tabular-nums">{plate}</span>
          <span className="text-neutral-600">{[m.jobScope, whenOf(m.date, m.timeSlot)].filter(Boolean).join(' · ')}</span>
          {m.status && <StatusBadge tone="muted">{statusLabel(m.status)}</StatusBadge>}
        </p>
        <ClaimLines member={m} />
      </div>
      {canEdit && (
        <Button variant="ghost" size="compact" onClick={onUnlink} aria-label={`Unlink ${plate} from this trip`}>Unlink</Button>
      )}
    </li>
  );
}

/** Stable unique keys: ccr + visit, with a counter when the same pair repeats. */
function keyedClaims(claims: Member['claims']) {
  const seen = new Map<string, number>();
  return claims.map((claim) => {
    const base = `${claim.ccrEmail ?? claim.ccrName ?? 'ccr'}-${claim.visitSeq ?? 'x'}-${claim.state}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: `${base}-${n}`, claim };
  });
}

function ClaimLines({ member }: { member: Member }) {
  return (
    <>
      {keyedClaims(member.claims).map(({ key, claim: c }) => (
        <p key={key} className="text-xs text-neutral-600">
          {c.ccrName ? `${c.ccrName}: ` : ''}{sameTripClaimLine(c)}
        </p>
      ))}
    </>
  );
}

function SelfClaims({ member }: { member: Member }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs font-semibold text-neutral-600">This job</p>
      <ClaimLines member={member} />
    </div>
  );
}

function RetroNotice({ retro }: { retro: RetroResult }) {
  const lines = retroNotices(retro);
  if (lines.length === 0) return null;
  return (
    <div role="status" className="rounded-lg border border-[var(--color-warm-border)] bg-surface px-3 py-2 text-sm text-ink">
      <ul className="space-y-1">
        {lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}

function candidateLine(c: LinkCandidate): string {
  return [c.model, c.jobScope, whenOf(c.date, c.timeSlot), c.ccr, c.status ? statusLabel(c.status) : null]
    .filter(Boolean)
    .join(' · ');
}

/** Inline plate search over the jobs that could join this trip. */
function LinkPicker({ jobId, onClose, onLinked }: { jobId: string; onClose: () => void; onLinked: (retro: RetroResult) => void }) {
  const [term, setTerm] = useState('');
  const [chosen, setChosen] = useState<LinkCandidate | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const debounced = useDebounced(term);
  const search = useSameTripCandidates(jobId, debounced);
  const link = useLinkSameTrip(jobId);
  const rows = search.data ?? [];

  return (
    <div className="space-y-2 rounded-lg border border-[var(--color-warm-border)] p-3">
      <div className="flex items-center gap-2">
        <input
          type="search"
          value={term}
          onChange={(e) => { setTerm(e.target.value); link.reset(); }}
          placeholder="Search by plate"
          aria-label="Search jobs to link by plate"
          ref={inputRef}
          className="h-9 min-w-0 flex-1 rounded-md border border-neutral-200 bg-surface-raised px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink"
        />
        <Button variant="ghost" size="dense" onClick={onClose}>Cancel</Button>
      </div>
      {search.isError && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{search.error.message}</p>}
      {link.isError && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{link.error.message}</p>}
      {debounced.trim().length >= 2 && search.isSuccess && rows.length === 0 && (
        <p className="text-sm text-neutral-500">No matching jobs.</p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-[var(--color-warm-border)] rounded-md border border-[var(--color-warm-border)]">
          {rows.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => { link.reset(); setChosen(c); }}
                aria-label={`Link ${c.vehicleNumber ?? 'job'}`}
                className="interactive flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
              >
                <span className="font-semibold tabular-nums text-ink">{c.vehicleNumber ?? '—'}</span>
                <span className="text-neutral-600">{candidateLine(c)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={chosen !== null}
        onClose={() => setChosen(null)}
        onConfirm={() => {
          const target = chosen;
          if (!target) return;
          link.mutate(target.id, { onSuccess: (r) => onLinked(r.retro), onSettled: () => setChosen(null) });
        }}
        loading={link.isPending}
        variant="info"
        title={`Link ${chosen?.vehicleNumber ?? 'this job'} as the same trip?`}
        description={LINK_CONFIRM_TEXT}
        confirmLabel="Link"
        cancelLabel="Cancel"
      />
    </div>
  );
}
