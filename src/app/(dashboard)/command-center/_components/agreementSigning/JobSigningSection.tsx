'use client';

import { useState } from 'react';
import { toast } from '@/components/ui/Toast';
import type { Box } from '@/lib/agreementSigning/box';
import PlacementDialog from './PlacementDialog';
import SigningActions from './SigningActions';
import type { SigningTile } from './types';
import { useJobSigning } from './useJobSigning';

export interface JobSigningSectionProps {
  jobId: string;
  tiles: readonly SigningTile[];
  canUpload: boolean;
  canVoid: boolean;
  /** Bumped after an upload started a signing: opens the placement dialog once it loads. */
  placeRequest: number;
}

const failed = (err: unknown) => toast.error(err instanceof Error ? err.message : 'Request failed');

/** The job's active rental-agreement signing: state, actions and the placement dialog. */
export default function JobSigningSection({ jobId, tiles, canUpload, canVoid, placeRequest }: JobSigningSectionProps) {
  const { query, confirm, cancel, voidSigning, retry, replace } = useJobSigning(jobId, tiles.length > 0 || placeRequest > 0);
  const [placing, setPlacing] = useState(false);
  const active = query.data?.active ?? null;
  const placement = query.data?.placement ?? null;
  const busy = confirm.isPending || cancel.isPending || voidSigning.isPending || retry.isPending || replace.isPending;

  // A new upload request opens the dialog (state adjusted during render, not in an effect).
  const [seenRequest, setSeenRequest] = useState(placeRequest);
  if (placeRequest !== seenRequest) {
    setSeenRequest(placeRequest);
    if (placeRequest > 0) setPlacing(true);
  }

  if (!active) return null;
  const tile = tiles.find(t => t.signingId === active.id);
  const dialogReady = placing && canUpload && active.status === 'placing' && placement !== null;

  return (
    <>
      <SigningActions
        signing={active}
        noOpenVisit={tile?.noOpenVisit}
        jobFailed={tile?.jobFailed}
        canUpload={canUpload}
        canVoid={canVoid}
        busy={busy}
        onPlace={() => setPlacing(true)}
        onReplace={file => replace.mutate(file, {
          onSuccess: () => {
            toast.success('PDF replaced. Place the signature box again.');
            setPlacing(true);
          },
          onError: failed,
        })}
        onVoid={reason => voidSigning.mutate(reason, { onSuccess: () => toast.success('Agreement voided.'), onError: failed })}
        onRetry={() => retry.mutate(undefined, { onSuccess: () => toast.success('Signed copy saved.'), onError: failed })}
      />
      {dialogReady && (
        <PlacementDialog
          key={active.id}
          open
          signing={active}
          placement={placement}
          busy={busy}
          onClose={() => setPlacing(false)}
          onConfirm={(body: { signPage: number; box: Box }) => confirm.mutate(body, {
            onSuccess: () => {
              setPlacing(false);
              toast.success('Sent to the CCR phone for the customer to sign.');
            },
            onError: failed,
          })}
          onCancelSigning={() => cancel.mutate(undefined, {
            onSuccess: () => {
              setPlacing(false);
              toast.success('Signing cancelled. The PDF stays attached.');
            },
            onError: failed,
          })}
        />
      )}
    </>
  );
}
