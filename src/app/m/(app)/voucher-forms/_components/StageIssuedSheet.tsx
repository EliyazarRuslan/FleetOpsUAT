'use client';

import { useId } from 'react';
import Dialog from '@/components/ui/Dialog';
import GeneratedScreen from './GeneratedScreen';

interface StageIssuedSheetProps {
  voucherId: number;
  voucherNo: string;
  /** The stage just signed, as the editor names it (`stageLabel`). */
  stageLabel: string;
  /** Every stage is signed — the voucher is issued and closed. */
  final: boolean;
  /** The sign or its issue is waiting on the phone for a connection. */
  queued: boolean;
  /** Back to the voucher (the next stage, or the signed record). */
  onContinue: () => void;
  /** Back to the voucher list. */
  onDone: () => void;
}

function wording({ voucherNo, stageLabel, final, queued }: Pick<StageIssuedSheetProps, 'voucherNo' | 'stageLabel' | 'final' | 'queued'>) {
  if (queued) {
    return {
      title: 'Signed — will sync',
      message: `${stageLabel} is saved on this phone and the PDF is issued when it syncs. You can send the customer copy once it has synced.`,
    };
  }
  if (final) return { title: 'Voucher generated', message: `${voucherNo} is signed and issued.` };
  return {
    title: `${stageLabel} signed`,
    message: `${voucherNo} stays open for the next stage. The PDF shows what is signed so far.`,
  };
}

/**
 * Shown right after a signature: the PDF for the stages signed so far (or the
 * final voucher), the customer copy, and the way back. The editor stays under
 * it — Continue (or the close control) returns to it; Done, after the last
 * stage, goes back to the list.
 */
export default function StageIssuedSheet(props: StageIssuedSheetProps) {
  const { voucherId, voucherNo, final, queued, onContinue, onDone } = props;
  const titleId = useId();
  const { title, message } = wording(props);
  const done = final && !queued;
  return (
    <Dialog isOpen onClose={onContinue} variant="sheet-bottom" size="sm" ariaLabelledBy={titleId} className="max-h-[92dvh]">
      <div className="flex items-center justify-between px-3 pt-2">
        <span aria-hidden className="size-11" />
        <span aria-hidden className="h-1 w-10 rounded-xs bg-[var(--color-neutral-300)]" />
        <button type="button" onClick={onContinue} aria-label="Close" className="interactive flex size-11 items-center justify-center rounded-full text-neutral-600">
          <svg aria-hidden className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      <GeneratedScreen
        voucherNo={voucherNo}
        voucherId={voucherId}
        titleId={titleId}
        title={title}
        message={message}
        queued={queued}
        actionLabel={done ? 'Done' : 'Continue'}
        onAction={done ? onDone : onContinue}
      />
    </Dialog>
  );
}
