'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import type { Box } from '@/lib/agreementSigning/box';
import PlacementDialog from './PlacementDialog';
import SigningActions from './SigningActions';
import type { PlaceRequest, SigningTile } from './types';
import { useJobSigning } from './useJobSigning';

export interface JobSigningSectionProps {
  jobId: string;
  tiles: readonly SigningTile[];
  canUpload: boolean;
  canVoid: boolean;
  /** Set after an upload started a signing: opens placement once that signing has loaded. */
  placeRequest: PlaceRequest | null;
}

const failed = (err: unknown) => toast.error(err instanceof Error ? err.message : 'Request failed');
const NO_PREVIEW = "The page previews for this PDF couldn't be made. Cancel signing and upload a clearer scan.";
const LOAD_FAILED = "The rental agreement couldn't be loaded.";

/** The job's active rental-agreement signing: state, actions and the placement dialog. */
export default function JobSigningSection({ jobId, tiles, canUpload, canVoid, placeRequest }: JobSigningSectionProps) {
  const enabled = tiles.length > 0 || placeRequest !== null;
  const { query, confirm, cancel, voidSigning, retry, replace } = useJobSigning(jobId, enabled);
  // The signing staff asked to place. The dialog opens only once the loaded signing is
  // that one, so a cached older signing can never be placed by mistake.
  const [placingId, setPlacingId] = useState<string | null>(null);
  const busy = confirm.isPending || cancel.isPending || voidSigning.isPending || retry.isPending || replace.isPending;

  // A new upload request (state adjusted during render, not in an effect).
  const [seenSeq, setSeenSeq] = useState(0);
  if (placeRequest && placeRequest.seq !== seenSeq) {
    setSeenSeq(placeRequest.seq);
    setPlacingId(placeRequest.signingId);
  }

  // A disabled query keeps its last data: ignore it.
  const active = enabled ? query.data?.active ?? null : null;
  const placement = enabled ? query.data?.placement ?? null : null;

  if (!active) {
    if (!enabled || !query.isError) return null;
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 py-2 text-sm text-neutral-700">
        <span>{LOAD_FAILED}</span>
        <Button size="sm" variant="command" onClick={() => void query.refetch()} disabled={query.isFetching}>Try again</Button>
      </div>
    );
  }
  const tile = tiles.find(t => t.signingId === active.id);
  const cancelSigning = () => cancel.mutate(undefined, {
    onSuccess: () => {
      setPlacingId(null);
      toast.success('Signing cancelled. The PDF stays attached.');
    },
    onError: failed,
  });
  const wantsPlacing = placingId === active.id && canUpload && active.status === 'placing';
  const dialogReady = wantsPlacing && placement !== null;

  return (
    <>
      <SigningActions
        signing={active}
        noOpenVisit={tile?.noOpenVisit}
        jobFailed={tile?.jobFailed}
        canUpload={canUpload}
        canVoid={canVoid}
        busy={busy}
        onPlace={() => {
          if (!placement) toast.error(NO_PREVIEW);
          else setPlacingId(active.id);
        }}
        onReplace={file => replace.mutate(file, {
          onSuccess: data => {
            toast.success('PDF replaced. Place the signature box again.');
            setPlacingId(data.id ?? null);
          },
          onError: failed,
        })}
        onVoid={(reason, done) => voidSigning.mutate(reason, {
          onSuccess: () => {
            done();
            toast.success('Agreement voided.');
          },
          onError: failed,
        })}
        onRetry={() => retry.mutate(undefined, { onSuccess: () => toast.success('Signed copy saved.'), onError: failed })}
      />
      {active.status === 'placing' && canUpload && placement === null && !query.isFetching && (
        <div role="alert" className="flex flex-wrap items-center gap-2 pb-2 text-sm text-[var(--status-danger-fg)]">
          <span>{NO_PREVIEW}</span>
          <Button size="sm" variant="danger" onClick={cancelSigning} disabled={busy}>Cancel signing</Button>
        </div>
      )}
      {query.isError && !query.isFetching && (
        <div role="alert" className="flex flex-wrap items-center gap-2 pb-2 text-sm text-neutral-700">
          <span>{LOAD_FAILED} What you see may be out of date.</span>
          <Button size="sm" variant="command" onClick={() => void query.refetch()}>Try again</Button>
        </div>
      )}
      {dialogReady && (
        <PlacementDialog
          key={active.id}
          open
          signing={active}
          placement={placement}
          busy={busy}
          onClose={() => setPlacingId(null)}
          onConfirm={(body: { signPage: number; box: Box }) => confirm.mutate(body, {
            onSuccess: () => {
              setPlacingId(null);
              toast.success('Sent to the CCR phone for the customer to sign.');
            },
            onError: failed,
          })}
          onCancelSigning={cancelSigning}
        />
      )}
    </>
  );
}
