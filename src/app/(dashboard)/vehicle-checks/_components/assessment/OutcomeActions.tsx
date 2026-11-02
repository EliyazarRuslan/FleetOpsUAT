'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';
import type { Outcome } from '@/lib/damageBilling/settlement';
import { useSettleActions } from '../../_lib/assessment/settle';
import type { AssessmentView } from '../../_lib/assessment/types';

interface OutcomeActionsProps {
  view: AssessmentView;
  onError: (error: unknown) => void;
}

const COPY: Record<Outcome, { button: string; title: string; description: string; reason?: { label: string; placeholder: string }; done: string }> = {
  ACCEPTED: {
    button: 'Accepted', title: 'Customer accepted?', done: 'Recorded as accepted',
    description: 'The settlement closes as accepted. The draft charge stays with Customer Charges for billing.',
  },
  DISPUTED: {
    button: 'Disputed', title: 'Customer disputes the settlement?', done: 'Recorded as disputed',
    description: 'If the charge was already sent it is marked disputed too.',
    reason: { label: 'What does the customer dispute?', placeholder: 'e.g. Says the dent was there at check-out' },
  },
  WAIVED: {
    button: 'Waive', title: 'Waive this settlement?', done: 'Waived',
    description: 'The linked customer charge is waived as well (unless it is already paid).',
    reason: { label: 'Why is it waived?', placeholder: 'e.g. Goodwill for a long-term customer' },
  },
};

/** SENT + damage:outcome — the customer's answer as recorded by the CCE (spec A1). */
export default function OutcomeActions({ view, onError }: OutcomeActionsProps) {
  const { outcome } = useSettleActions(view);
  const [open, setOpen] = useState<Outcome | null>(null);
  const copy = open ? COPY[open] : null;
  return (
    <>
      {(['WAIVED', 'DISPUTED', 'ACCEPTED'] as const).map((o) => (
        <Button key={o} variant={o === 'ACCEPTED' ? 'primary' : 'command'} size="sm" disabled={outcome.isPending} onClick={() => setOpen(o)}>
          {COPY[o].button}
        </Button>
      ))}
      <ConfirmDialog
        open={open !== null}
        onClose={() => setOpen(null)}
        loading={outcome.isPending}
        title={copy?.title ?? ''}
        description={copy?.description}
        confirmLabel={copy?.button ?? 'Confirm'}
        variant={open === 'WAIVED' ? 'warning' : 'info'}
        reason={copy?.reason}
        onConfirm={({ reason }) => {
          if (!open) return;
          const done = COPY[open].done;
          outcome.mutate({ outcome: open, note: reason }, {
            onSuccess: () => {
              setOpen(null);
              toast.success(done);
            },
            onError: (error) => {
              setOpen(null);
              onError(error);
            },
          });
        }}
      />
    </>
  );
}
