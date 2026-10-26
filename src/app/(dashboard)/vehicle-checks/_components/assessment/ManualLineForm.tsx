'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import type { DraftAction } from '../../_lib/assessment/draft';
import { parseAmount } from '../../_lib/assessment/draft';

interface ManualLineFormProps {
  dispatch: (a: DraftAction) => void;
  onDone: () => void;
}

/** Add a charge the engine does not price (label, amount, reason). */
export default function ManualLineForm({ dispatch, onDone }: ManualLineFormProps) {
  const id = useId();
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const amount = parseAmount(text);
  const ready = label.trim() !== '' && reason.trim() !== '' && amount !== undefined && amount !== null;

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <Input id={`${id}-label`} label="Description" inputSize="sm" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Seat cover replacement" />
        <Input
          id={`${id}-amount`}
          label="Amount"
          unit="S$, before GST"
          inputMode="decimal"
          inputSize="sm"
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={amount === undefined ? '0–100,000, up to 2 decimals' : undefined}
        />
      </div>
      <Input id={`${id}-reason`} label="Reason (required)" inputSize="sm" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      <p role="status" className="rounded-md bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
        A manual charge above $0 needs manager approval before the settlement can be signed.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="command" size="sm" onClick={onDone}>Cancel</Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!ready}
          onClick={() => {
            if (!ready) return;
            dispatch({ type: 'addManual', line: { id: crypto.randomUUID(), label: label.trim(), amount, reason: reason.trim() } });
            onDone();
          }}
        >
          Add charge
        </Button>
      </div>
    </div>
  );
}
