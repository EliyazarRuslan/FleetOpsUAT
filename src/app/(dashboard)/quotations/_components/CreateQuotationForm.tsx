'use client';

import { useId, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { DateField } from '@/components/ui/form/DateField';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { fmtMoney } from '@/lib/format/number';
import QuotationLineEditor from './QuotationLineEditor';
import { blankLine, draftTotals, lineTouched, quotationMissing, toApiItems, type DraftLine } from './quotationForm';

interface Header {
  customer_name: string;
  customer_code: string;
  vehicle_regno: string;
  wo_num: string;
  valid_until: string;
  notes: string;
}

const EMPTY_HEADER: Header = { customer_name: '', customer_code: '', vehicle_regno: '', wo_num: '', valid_until: '', notes: '' };

function Totals({ lines }: { lines: readonly DraftLine[] }) {
  const t = draftTotals(lines);
  return (
    <dl className="ml-auto w-full max-w-56 space-y-1 text-sm">
      <div className="flex justify-between text-neutral-600"><dt>Subtotal</dt><dd className="tabular-nums">{fmtMoney(t.subtotal)}</dd></div>
      <div className="flex justify-between text-neutral-600"><dt>GST (9%)</dt><dd className="tabular-nums">{fmtMoney(t.gst)}</dd></div>
      <div className="flex justify-between border-t border-[var(--color-warm-border)] pt-1 font-semibold text-charcoal"><dt>Total</dt><dd className="tabular-nums">{fmtMoney(t.total)}</dd></div>
    </dl>
  );
}

async function postQuotation(header: Header, lines: readonly DraftLine[]): Promise<void> {
  const res = await fetch('/api/quotations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...header, customer_name: header.customer_name.trim(), items: toApiItems(lines) }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || `Couldn't save the quotation (HTTP ${res.status})`);
  }
}

/**
 * New quotation (medium dialog): customer and plate from the master lists,
 * lines that can never be $0, 9% GST preview. The API stores every new
 * quotation as a draft, so the primary action says exactly that.
 */
export default function CreateQuotationModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const formId = useId();
  const nextKey = useRef(1);
  const [header, setHeader] = useState<Header>(EMPTY_HEADER);
  const [lines, setLines] = useState<DraftLine[]>([blankLine('k0')]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const missing = quotationMissing(header.customer_name, lines);
  const dirty = JSON.stringify(header) !== JSON.stringify(EMPTY_HEADER) || lines.length > 1 || lines.some(lineTouched);
  const set = (patch: Partial<Header>) => setHeader((prev) => ({ ...prev, ...patch }));
  const patchLine = (key: string, patch: Partial<DraftLine>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = () => {
    // Key minted outside the updater so the updater stays pure.
    const line = blankLine(`k${nextKey.current++}`);
    setLines((prev) => [...prev, line]);
  };
  const reset = () => { setHeader(EMPTY_HEADER); setLines([blankLine('k0')]); setFormError(null); };
  const close = () => { reset(); onClose(); };

  const submit = async (e: React.FormEvent) => {
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form posting with fetch, no SSR submission
    e.preventDefault();
    if (missing.length > 0) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await postQuotation(header, lines);
      reset();
      onCreated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't save the quotation");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="md"
      dirty={dirty}
      title="New quotation"
      description="Saved as a draft; it then waits for approval."
      footer={
        <ModalFooter
          primaryLabel={submitting ? 'Saving…' : 'Save draft'}
          form={formId}
          loading={submitting}
          disabled={missing.length > 0}
          hint={<SubmitHint id={`${formId}-missing`} missing={missing} />}
          primaryDescribedBy={missing.length ? `${formId}-missing` : undefined}
        />
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4" noValidate>
        <LookupCombobox
          kind="customer" id={`${formId}-customer`} label="Customer" required allowFreeText
          value={header.customer_name}
          onChange={(v, opt) => set({ customer_name: v, customer_code: opt?.hint ?? '' })}
          hint={header.customer_code ? `Customer code ${header.customer_code}` : undefined}
          placeholder="Search customer"
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <LookupCombobox kind="plate" id={`${formId}-plate`} label="Vehicle plate" allowFreeText value={header.vehicle_regno} onChange={(v) => set({ vehicle_regno: v.toUpperCase() })} placeholder="Search plate" />
          <Input id={`${formId}-wo`} label="Work order no." value={header.wo_num} onChange={(e) => set({ wo_num: e.target.value })} />
        </div>
        <DateField id={`${formId}-valid`} label="Valid until" value={header.valid_until} onChange={(v) => set({ valid_until: v })} className="sm:max-w-[50%]" />

        <section aria-labelledby={`${formId}-lines`} className="space-y-2 border-t border-[var(--color-warm-border)] pt-4">
          <div className="flex items-center justify-between">
            <h3 id={`${formId}-lines`} className="section-title">Lines</h3>
            <Button type="button" variant="command" size="compact" onClick={addLine}>+ Add line</Button>
          </div>
          {lines.map((l, i) => (
            <QuotationLineEditor
              key={l.key}
              line={l}
              index={i}
              showIssue={lineTouched(l)}
              canRemove={lines.length > 1}
              onChange={(patch) => patchLine(l.key, patch)}
              onRemove={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
            />
          ))}
          <Totals lines={lines} />
        </section>

        <Textarea id={`${formId}-notes`} label="Notes" rows={2} value={header.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Optional" />
        {formError && <p role="alert" className="text-xs text-[var(--color-danger)]">{formError}</p>}
      </form>
    </Modal>
  );
}
