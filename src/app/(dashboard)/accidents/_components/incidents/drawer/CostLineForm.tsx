'use client';

import { useId, useState } from 'react';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { COST_CLAIM_TYPE_LABELS, COST_TYPE_LABELS, optionsOf, PAYER_LABELS } from '@/lib/accidents/labels';
import type { CostLineDto } from '@/lib/accidents/web/types';
import { draftFromLine, emptyCostDraft, validateCostDraft, type CostDraft, type CostDraftErrors } from './costModel';

interface CostLineFormProps {
  /** The line being edited; omit to add a new one. */
  line?: CostLineDto;
  saving: boolean;
  /** Server error from the last attempt (shown above the buttons). */
  serverError: string | null;
  /** Called with a valid body; the caller saves and closes the form. */
  onSubmit: (body: Record<string, string>) => void;
  onClose: () => void;
}

const COST_TYPE_OPTIONS = optionsOf(COST_TYPE_LABELS);
const CLAIM_TYPE_OPTIONS = optionsOf(COST_CLAIM_TYPE_LABELS);
const PAYER_OPTIONS = optionsOf(PAYER_LABELS);

/**
 * Add or edit one cost line. Mounted only while open, so the draft starts
 * fresh each time without a reset effect.
 */
export default function CostLineForm({ line, saving, serverError, onSubmit, onClose }: CostLineFormProps) {
  const formId = useId();
  const [draft, setDraft] = useState<CostDraft>(() => (line ? draftFromLine(line) : emptyCostDraft()));
  const [errors, setErrors] = useState<CostDraftErrors>({});
  const [dirty, setDirty] = useState(false);
  const set = (key: keyof CostDraft) => (value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = validateCostDraft(draft);
    setErrors(result.errors);
    if (result.body) onSubmit(result.body);
  };

  const alert = serverError ?? (Object.keys(errors).length > 0 ? 'Check the highlighted fields.' : null);

  return (
    <Modal
      open
      onClose={onClose}
      title={line ? 'Edit cost line' : 'Add cost line'}
      description="Amounts are in SGD with up to 2 decimals."
      dirty={dirty}
      footer={(
        <ModalFooter
          primaryLabel={line ? 'Save changes' : 'Add line'}
          form={formId}
          loading={saving}
          hint={alert ? <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{alert}</p> : undefined}
        />
      )}
    >
      <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <Select id={`${formId}-type`} label="Cost type" required options={COST_TYPE_OPTIONS} value={draft.costType} placeholder="Pick a type" error={errors.costType} onChange={(e) => set('costType')(e.target.value)} />
        <Select id={`${formId}-claim`} label="Claim type" required options={CLAIM_TYPE_OPTIONS} value={draft.claimType} placeholder="Pick a claim type" error={errors.claimType} onChange={(e) => set('claimType')(e.target.value)} />
        <Select id={`${formId}-payer`} label="Payer" required options={PAYER_OPTIONS} value={draft.payer} placeholder="Who pays" error={errors.payer} onChange={(e) => set('payer')(e.target.value)} />
        <Input id={`${formId}-amount`} label="Amount" unit="SGD" required inputMode="decimal" autoComplete="off" placeholder="0.00" value={draft.amount} error={errors.amount} onChange={(e) => set('amount')(e.target.value)} />
        <Input id={`${formId}-invoice`} label="Invoice no." autoComplete="off" value={draft.invoiceNo} error={errors.invoiceNo} onChange={(e) => set('invoiceNo')(e.target.value)} className="sm:col-span-2" />
        <Textarea id={`${formId}-note`} label="Note" rows={3} value={draft.note} error={errors.note} onChange={(e) => set('note')(e.target.value)} className="sm:col-span-2" />
      </form>
    </Modal>
  );
}
