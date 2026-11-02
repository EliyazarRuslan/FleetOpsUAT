'use client';

import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { canSign, hasUnapprovedRaise } from '@/lib/damageBilling/adjustments';
import type { useAssessmentActions } from '../../_lib/assessment/api';
import { coarseBlockReason } from '../../_lib/assessment/format';
import type { AdjustedLine, AssessmentView } from '../../_lib/assessment/types';
import type { AssessmentDraftState } from '../../_lib/assessment/useAssessmentDraft';

interface EditorActionsProps {
  view: AssessmentView;
  editor: AssessmentDraftState;
  actions: ReturnType<typeof useAssessmentActions>;
  onError: (error: unknown) => void;
}

interface EditorState { lines: AdjustedLine[]; saveBlocked: boolean; readyOk: boolean; readyTitle: string | undefined }

/** Pure: what Save and Mark ready may do right now, and why not. */
function editorStateOf(view: AssessmentView, editor: AssessmentDraftState, saving: boolean): EditorState {
  const { preview, dirty, conflict } = editor;
  const lines = preview?.result.lines ?? [];
  const issues = preview?.result.issues.length ?? 0;
  // Out of date (rate card / GST changed): saving with no edits reprices it.
  const nothingToSave = !dirty && !view.recomputed.outOfDate;
  const saveBlocked = nothingToSave || conflict || saving || issues > 0;
  const readyOk = view.canSign && canSign(view.status, lines, view.recomputed.coarseMarkIds) && !dirty && !conflict;
  const readyTitle = readyOk ? undefined : coarseBlockReason(view) ?? 'Every line priced, no raise waiting, changes saved';
  return { lines, saveBlocked, readyOk, readyTitle };
}

/** CCE: "Mark ready" (DRAFT, signable, saved) and Save (full state + rowVersion). */
export default function EditorActions({ view, editor, actions, onError }: EditorActionsProps) {
  const { draft } = editor;
  const { lines, saveBlocked, readyOk, readyTitle } = editorStateOf(view, editor, actions.save.isPending);

  return (
    <>
      {view.status === 'DRAFT' && (
        <Button
          variant="command"
          size="sm"
          disabled={!readyOk || actions.ready.isPending}
          title={readyTitle}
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
