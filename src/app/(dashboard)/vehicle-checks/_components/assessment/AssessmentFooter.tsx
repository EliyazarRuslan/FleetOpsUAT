'use client';

import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { isSigned } from '@/lib/damageBilling/settlement';
import { isConflict, useAssessmentActions } from '../../_lib/assessment/api';
import type { AssessmentCan, AssessmentView } from '../../_lib/assessment/types';
import type { AssessmentDraftState } from '../../_lib/assessment/useAssessmentDraft';
import EditorActions from './EditorActions';
import ManagerActions from './ManagerActions';
import OutcomeActions from './OutcomeActions';
import SettleActions from './SettleActions';

interface AssessmentFooterProps {
  view: AssessmentView;
  editor: AssessmentDraftState;
  can: AssessmentCan;
  onReload: () => void;
}

function ConflictBanner({ dirty, onReload }: { dirty: boolean; onReload: () => void }) {
  return (
    <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-md bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger-fg)]">
      <span>Someone else changed this assessment.{dirty ? ' Reloading discards your unsaved changes.' : ''}</span>
      <Button variant="command" size="sm" onClick={onReload}>Reload</Button>
    </div>
  );
}

const STATUS_HINT: Partial<Record<AssessmentView['status'], string>> = {
  PENDING_MANAGER: 'Waiting for a manager to approve the raise.',
  READY: 'Ready to sign.',
  SENT: 'Sent to the customer — record their answer.',
  NO_CHARGE: 'Nothing billable — closed as no charge. Reopen it to add a manual charge or a mileage allowance.',
};

function statusHint(view: AssessmentView, dirty: boolean): string {
  if (dirty) return 'Unsaved changes';
  if (view.sendClaimActive) return 'Sending to the customer…';
  if (isSigned(view)) return 'Signed — ready to send.';
  if (view.status === 'NO_CHARGE') return STATUS_HINT.NO_CHARGE ?? '';
  if (!view.editable) return `This assessment is ${view.status.toLowerCase().replace('_', ' ')} and can no longer be edited.`;
  return STATUS_HINT[view.status] ?? '';
}

/** Save, mark ready and the manager's approve / send back, with 409 → reload. */
export default function AssessmentFooter({ view, editor, can, onReload }: AssessmentFooterProps) {
  const actions = useAssessmentActions(view.id);
  const onError = (error: unknown) => {
    if (isConflict(error)) editor.markConflict();
    toast.error(plainErrorMessage(error));
  };

  return (
    <footer className="shrink-0 border-t border-[var(--color-warm-border)] bg-surface-raised px-6 py-3">
      {editor.conflict && <ConflictBanner dirty={editor.dirty} onReload={onReload} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="mr-auto text-xs font-medium text-neutral-600" aria-live="polite">{statusHint(view, editor.dirty)}</p>
        {view.status === 'PENDING_MANAGER' && can.approve && (
          <ManagerActions view={view} actions={actions} dirty={editor.dirty} onError={onError} onDone={(m) => toast.success(m)} />
        )}
        {can.assess && view.editable && <EditorActions view={view} editor={editor} actions={actions} onError={onError} />}
        {can.assess && view.status === 'NO_CHARGE' && (
          <Button
            variant="command"
            size="sm"
            loading={actions.reopen.isPending}
            onClick={() => actions.reopen.mutate(view.rowVersion, { onSuccess: () => toast.success('Reopened as a draft'), onError })}
          >
            Reopen
          </Button>
        )}
        {(can.assess || can.send) && <SettleActions view={view} canSend={can.send} dirty={editor.dirty} onError={onError} />}
        {can.outcome && view.status === 'SENT' && <OutcomeActions view={view} onError={onError} />}
      </div>
    </footer>
  );
}
