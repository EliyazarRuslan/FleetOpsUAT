'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import { money } from '../../_lib/assessment/format';
import { sendDraftErrors, type SendDraft } from '../../_lib/assessment/settle';
import type { AssessmentView } from '../../_lib/assessment/types';

interface SendSettlementDialogProps {
  view: AssessmentView;
  open: boolean;
  sending: boolean;
  onClose: () => void;
  onSend: (draft: SendDraft) => void;
}

/** Email the signed statement: To prefilled with the customer's email (editable), up to 5 cc, an optional note. */
export default function SendSettlementDialog({ view, open, sending, onClose, onSend }: SendSettlementDialogProps) {
  const id = useId();
  const [draft, setDraft] = useState<SendDraft>(() => ({ to: view.defaultRecipients.join(', '), cc: '', message: '' }));
  const [touched, setTouched] = useState(false);
  const errors = sendDraftErrors(draft);
  const shown = touched ? errors : null;
  const set = (key: keyof SendDraft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  return (
    <Dialog isOpen={open} onClose={onClose} size="md" ariaLabelledBy={`${id}-title`} dirty={touched && !sending}>
      <div className="flex flex-col gap-4 p-6">
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold text-charcoal">Send {view.ref} to the customer</h2>
          <p className="mt-1 text-sm text-neutral-600">
            The signed statement ({money(view.total)} incl. GST) is attached. Sending raises a draft customer charge.
          </p>
        </div>
        <Input
          id={`${id}-to`}
          label="To"
          hint="Up to 5, separated by commas"
          value={draft.to}
          onChange={set('to')}
          onBlur={() => setTouched(true)}
          error={shown?.to}
          placeholder="customer@example.com"
        />
        <Input id={`${id}-cc`} label="Cc (optional)" value={draft.cc} onChange={set('cc')} onBlur={() => setTouched(true)} error={shown?.cc} />
        <Textarea id={`${id}-message`} label="Message (optional)" rows={4} maxLength={2000} value={draft.message} onChange={set('message')} error={shown?.message} />
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose} disabled={sending}>Cancel</Button>
          <Button
            variant="primary"
            size="sm"
            loading={sending}
            disabled={sending}
            onClick={() => {
              setTouched(true);
              if (!errors) onSend(draft);
            }}
          >
            Send email
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
