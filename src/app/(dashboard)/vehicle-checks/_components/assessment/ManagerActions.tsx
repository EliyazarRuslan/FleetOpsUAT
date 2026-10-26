'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import type { useAssessmentActions } from '../../_lib/assessment/api';
import type { AssessmentView } from '../../_lib/assessment/types';

interface ManagerActionsProps {
  view: AssessmentView;
  actions: ReturnType<typeof useAssessmentActions>;
  /** Unsaved edits in this drawer: approve what is saved, not what is on screen. */
  dirty: boolean;
  onError: (error: unknown) => void;
  onDone: (message: string) => void;
}

/** PENDING_MANAGER + damage:approve-raise: approve the raised lines, or send back with a note. */
export default function ManagerActions({ view, actions, dirty, onError, onDone }: ManagerActionsProps) {
  const [sendingBack, setSendingBack] = useState(false);
  const busy = actions.approve.isPending || actions.sendBack.isPending;
  return (
    <>
      <Button
        variant="command"
        size="sm"
        disabled={busy || dirty}
        onClick={() => setSendingBack(true)}
      >
        Send back
      </Button>
      <Button
        variant="primary"
        size="sm"
        loading={actions.approve.isPending}
        disabled={busy || dirty}
        title={dirty ? 'Save or discard your changes first' : undefined}
        onClick={() => actions.approve.mutate(view.rowVersion, { onSuccess: () => onDone('Raise approved'), onError })}
      >
        Approve raise
      </Button>
      <ConfirmDialog
        open={sendingBack}
        onClose={() => setSendingBack(false)}
        loading={actions.sendBack.isPending}
        onConfirm={({ reason }) => actions.sendBack.mutate({ rowVersion: view.rowVersion, note: reason }, {
          onSuccess: () => {
            setSendingBack(false);
            onDone('Sent back to the CCE');
          },
          onError: (error) => {
            setSendingBack(false);
            onError(error);
          },
        })}
        title={`Send ${view.ref} back?`}
        description="The assessment returns to draft and the CCE sees your note."
        confirmLabel="Send back"
        variant="warning"
        reason={{ label: 'Note for the CCE', placeholder: 'e.g. Raise the dent package only to the workshop quote' }}
      />
    </>
  );
}
