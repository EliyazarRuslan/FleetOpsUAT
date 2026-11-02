'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { changeKindOf, parseAmount, reasonRequired, type ChangeKind } from '../../_lib/assessment/draft';
import { money } from '../../_lib/assessment/format';
import type { AdjustedLine } from '../../_lib/assessment/types';

interface LineEditFormProps {
  line: AdjustedLine;
  /** Pricing a "price needed" line above this is a raise (D2). */
  priceNeededThreshold: number;
  onApply: (amount: number | null, reason: string) => void;
  onCancel: () => void;
}

/** What the CCE is about to do, in the server's terms (mirrors adjustments.ts). */
function noticeOf(kind: ChangeKind, engine: number | null, threshold: number): { tone: 'warning' | 'info'; text: string } | null {
  if (kind === 'raise' && engine === null) return { tone: 'warning', text: `No rate card price and above ${money(threshold)} — needs manager approval before it can be signed.` };
  if (kind === 'raise') return { tone: 'warning', text: `Above the rate card (${money(engine)}) — needs manager approval before it can be signed.` };
  if (kind === 'lower') return { tone: 'info', text: `Below the rate card (${money(engine)}) — the reason is kept in the audit trail.` };
  if (kind === 'price') return { tone: 'info', text: `No rate card price — up to ${money(threshold)}, pricing it is not a raise.` };
  return null;
}

const NOTICE_CLS = {
  warning: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]',
} as const;

/** Inline amount + reason editor for one line. */
export default function LineEditForm({ line, priceNeededThreshold, onApply, onCancel }: LineEditFormProps) {
  const id = useId();
  const [text, setText] = useState(line.amount === null ? '' : line.amount.toFixed(2));
  const [reason, setReason] = useState(line.adjustReason ?? '');
  const amount = parseAmount(text);
  const kind = amount === undefined ? 'same' : changeKindOf(line.engineAmount, amount, priceNeededThreshold);
  const needsReason = reasonRequired(kind);
  const notice = noticeOf(kind, line.engineAmount, priceNeededThreshold);
  const blocked = amount === undefined || (needsReason && reason.trim() === '');

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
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
        <Input
          id={`${id}-reason`}
          label={needsReason ? 'Reason (required)' : 'Reason'}
          inputSize="sm"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          placeholder={kind === 'lower' ? 'e.g. goodwill, minor scuff' : 'Why this amount'}
        />
      </div>
      {notice && <p role="status" className={`rounded-md px-3 py-2 text-xs ${NOTICE_CLS[notice.tone]}`}>{notice.text}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="command" size="sm" onClick={onCancel}>Cancel</Button>
        <Button variant="primary" size="sm" disabled={blocked} onClick={() => onApply(amount ?? null, reason)}>Apply</Button>
      </div>
    </div>
  );
}
