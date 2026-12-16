'use client';

import { fmtDateTime } from '@/lib/format/date';
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { PREOPEN_MODULE } from '@/lib/preopen/types';
import { detailKey, isConflict, pdfHref, useQcMutations, type PreopenCheckDetail } from '../_lib/api';
import { signStateOf } from '../_lib/format';
import PreopenSection from './PreopenSection';
import QcFailForm, { type QcFailDraft } from './QcFailForm';

interface QcPanelProps {
  view: PreopenCheckDetail;
}

const SIGN_NOTICE = 'Your name and the time are printed on the QC Log as the QC Lead signature. The PDF is generated now.';

/** Signed by / when, and the QC Log (private bucket, served only through the pre-open PDF route). */
function SignedSummary({ view }: QcPanelProps) {
  return (
    <>
      <dl className="flex flex-col gap-2">
        <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 text-sm">
          <dt className="text-neutral-500">Signed</dt>
          <dd className="min-w-0 break-words font-medium text-ink">{`${view.qcSignedByName ?? 'QC Lead'} · ${fmtDateTime(view.qcSignedAt)}`}</dd>
        </div>
      </dl>
      {view.pdfReady && (
        <a href={pdfHref(view.id)} target="_blank" rel="noopener noreferrer" className="dashboard-touch touch-link interactive self-start text-sm font-medium text-ink underline underline-offset-2">
          View QC Log
        </a>
      )}
    </>
  );
}

function ConflictBanner({ onReload }: { onReload: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-fg)]">
      <span>Someone else changed this pre-open check.</span>
      <Button variant="command" size="sm" onClick={onReload}>Reload</Button>
    </div>
  );
}

/** preopen:qc-sign on a READY_FOR_QC check: sign off as Ready for Delivery (typed signature) or fail it back to prep. */
function QcDecision({ view }: QcPanelProps) {
  const qc = useQueryClient();
  const { pass, fail } = useQcMutations(view);
  const [confirming, setConfirming] = useState(false);
  const [failing, setFailing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const { signable, title } = signStateOf(view);
  const reasonId = useId();
  const reason = !signable && title ? title : null;
  const busy = pass.isPending || fail.isPending;
  const onError = (error: unknown) => {
    if (isConflict(error)) setConflict(true);
    toast.error(plainErrorMessage(error));
  };
  const onFail = (draft: QcFailDraft, after: () => void) => fail.mutate(draft, {
    onSuccess: () => {
      after();
      toast.success('QC failed — sent back to prep');
    },
    onError,
  });

  return (
    <>
      {conflict && <ConflictBanner onReload={() => void qc.invalidateQueries({ queryKey: detailKey(view.id) })} />}
      {failing ? (
        <QcFailForm pending={fail.isPending} onFail={onFail} onCancel={() => setFailing(false)} />
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          {reason && <p id={reasonId} className="mr-auto text-sm text-neutral-600">{reason}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setFailing(true)}>QC fail</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!signable || busy}
              loading={pass.isPending}
              title={title}
              aria-describedby={reason ? reasonId : undefined}
              onClick={() => setConfirming(true)}
            >
              Ready for Delivery
            </Button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        loading={pass.isPending}
        title={`Sign ${view.ref} off?`}
        description={SIGN_NOTICE}
        confirmLabel="Sign off"
        variant="info"
        onConfirm={() => pass.mutate(undefined, {
          onSuccess: () => {
            setConfirming(false);
            toast.success('Signed — ready for delivery');
          },
          onError: (error) => {
            setConfirming(false);
            onError(error);
          },
        })}
      />
    </>
  );
}

/**
 * QC sign-off. QC Leads (preopen:qc-sign) sign a READY_FOR_QC check off or fail
 * it; everyone with view access sees the signature and the QC Log link.
 */
export default function QcPanel({ view }: QcPanelProps) {
  const { canView, canDo } = useModulePermissions(PREOPEN_MODULE);
  const signed = view.qcSignedAt !== null;
  const deciding = view.status === 'READY_FOR_QC';
  if (!canView || (!signed && !deciding)) return null;
  const canSign = canDo('preopen:qc-sign');

  return (
    <PreopenSection title="QC sign-off">
      {signed && <SignedSummary view={view} />}
      {!signed && deciding && canSign && <QcDecision view={view} />}
      {!signed && deciding && !canSign && <p className="text-sm text-neutral-600">Waiting for a QC Lead to sign off.</p>}
    </PreopenSection>
  );
}
