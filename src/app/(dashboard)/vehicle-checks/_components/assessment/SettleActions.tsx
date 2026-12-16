'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { isSigned } from '@/lib/damageBilling/settlement';
import { coarseBlockReason } from '../../_lib/assessment/format';
import { pdfHref, useSettleActions } from '../../_lib/assessment/settle';
import type { AssessmentView } from '../../_lib/assessment/types';
import SendSettlementDialog from './SendSettlementDialog';

interface SettleActionsProps {
  view: AssessmentView;
  canSend: boolean;
  /** Unsaved edits in this drawer: sign what is saved, not what is on screen. */
  dirty: boolean;
  onError: (error: unknown) => void;
}

/** Pure: may the CCE sign now, and why not (broad marks first, then the general rule). */
function signStateOf(view: AssessmentView, dirty: boolean): { signable: boolean; title: string | undefined } {
  const coarse = coarseBlockReason(view);
  const signable = view.status === 'READY' && view.canSign && coarse === null && !view.recomputed.outOfDate && !dirty;
  return { signable, title: signable ? undefined : coarse ?? 'Every line priced, saved, and the rate card up to date' };
}

/** damage:send — sign a READY settlement (typed signature), then email it; "View PDF" once signed. */
export default function SettleActions({ view, canSend, dirty, onError }: SettleActionsProps) {
  const actions = useSettleActions(view);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const signed = isSigned(view);
  const { signable, title: signTitle } = signStateOf(view, dirty);

  return (
    <>
      {view.pdfReady && (
        <a href={pdfHref(view.id)} target="_blank" rel="noopener noreferrer" className="dashboard-touch touch-link interactive text-sm font-medium text-ink underline underline-offset-2">
          View PDF
        </a>
      )}
      {canSend && view.status === 'READY' && (
        <Button
          variant={signed ? 'command' : 'primary'}
          size="sm"
          disabled={!signable || actions.sign.isPending}
          loading={actions.sign.isPending}
          title={signTitle}
          onClick={() => setConfirming(true)}
        >
          {signed ? 'Sign again' : 'Sign'}
        </Button>
      )}
      {canSend && signed && (
        <Button variant="primary" size="sm" disabled={dirty} onClick={() => setSending(true)}>Send to customer</Button>
      )}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        loading={actions.sign.isPending}
        title={`Sign ${view.ref}?`}
        description="Your name and the time are printed on the settlement statement as the CCE signature. The PDF is generated now from the saved lines."
        confirmLabel="Sign settlement"
        variant="info"
        onConfirm={() => actions.sign.mutate(undefined, {
          onSuccess: () => {
            setConfirming(false);
            toast.success('Signed — ready to send');
          },
          onError: (error) => {
            setConfirming(false);
            onError(error);
          },
        })}
      />
      {sending && (
        <SendSettlementDialog
          view={view}
          open={sending}
          sending={actions.send.isPending}
          onClose={() => setSending(false)}
          onSend={(draft) => actions.send.mutate(draft, {
            onSuccess: () => {
              setSending(false);
              toast.success('Sent — a draft customer charge was raised');
            },
            onError,
          })}
        />
      )}
    </>
  );
}
