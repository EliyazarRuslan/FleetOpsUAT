'use client';

import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { canSign, hasUnapprovedRaise } from '@/lib/damageBilling/adjustments';
import type { useAssessmentActions } from '../../_lib/assessment/api';
import type { AssessmentView } from '../../_lib/assessment/types';
import type { AssessmentDraftState } from '../../_lib/assessment/useAssessmentDraft';

interface EditorActionsProps {
  view: AssessmentView;
  editor: AssessmentDraftState;
  actions: ReturnType<typeof useAssessmentActions>;
  onError: (error: unknown) => void;
}

/** CCE: "Mark ready" (DRAFT, signable, saved) and Save (full state + rowVersion). */
export default function EditorActions({ view, editor, actions, onError }: EditorActionsProps) {
  const { draft, preview, dirty, conflict } = editor;
  const lines = preview?.result.lines ?? [];
  const issues = preview?.result.issues.length ?? 0;
  const saveBlocked = !dirty || conflict || actions.save.isPending || issues > 0;
  const readyOk = view.canSign && canSign(view.status, lines) && !dirty && !conflict;

  return (
    <>
      {view.status === 'DRAFT' && (
        <Button
          variant="command"
          size="sm"
          disabled={!readyOk || actions.ready.isPending}
          title={readyOk ? undefined : 'Every line priced, no raise waiting, changes saved'}
          onClick={() => actions.ready.mutate(view.rowVersion, { onSuccess: () => toast.success('Marked ready to sign'), onError })}
        >
          Mark ready
        </Button>
      )}
      {draft && (
        <Button
          variant="primary"
          size="sm"
          loading={actions.save.isPending}
          disabled={saveBlocked}
          onClick={() => actions.save.mutate({ draft, rowVersion: view.rowVersion }, {
            onSuccess: (saved) => toast.success(saved.status === 'PENDING_MANAGER' ? 'Saved — sent to a manager' : 'Saved'),
            onError,
          })}
        >
          {hasUnapprovedRaise(lines) ? 'Save & send to manager' : 'Save'}
        </Button>
      )}
    </>
  );
}
