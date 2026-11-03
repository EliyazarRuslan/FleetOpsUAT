'use client';

import { useId, useState } from 'react';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Textarea from '@/components/ui/textarea';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { incidentApi } from '../../../_lib/incidentApi';
import { MAX_RECIPIENTS, parseRecipients } from './statementModel';

interface EmailStatementDialogProps {
  caseId: string;
  reportId: string;
  /** The driver's address on the statement, prefilled when present. */
  driverEmail: string | null;
  /** The user holds reveal-nric: may send the full-NRIC copy to company addresses. */
  canSendFull: boolean;
  onClose: () => void;
  onSent: (sentTo: string[]) => void;
  refresh: () => Promise<void>;
}

const NOTE_MAX = 500;

/** Email the signed statement PDF to 1–3 allowed addresses. Mounted only while open. */
export default function EmailStatementDialog({ caseId, reportId, driverEmail, canSendFull, onClose, onSent, refresh }: EmailStatementDialogProps) {
  const formId = useId();
  const [to, setTo] = useState(driverEmail ?? '');
  const [full, setFull] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseRecipients(to);
    if (parsed.error) { setError(parsed.error); return; }
    setBusy(true);
    setError(null);
    try {
      const result = await incidentApi.email(caseId, reportId, parsed.to, note.trim() || undefined, full);
      await refresh();
      onSent(result.sentTo);
    } catch (err) {
      setError(plainErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Email statement PDF"
      description={full ? 'This copy shows full NRICs: company addresses only, and the send is recorded in History.' : 'NRICs are masked on this copy.'}
      dirty={note.trim() !== '' || full || to !== (driverEmail ?? '')}
      footer={<ModalFooter primaryLabel="Send" form={formId} loading={busy} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-4">
        <Input
          id={`${formId}-to`}
          label="Send to"
          required
          type="text"
          inputMode="email"
          autoComplete="off"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          hint={full
            ? `Up to ${MAX_RECIPIENTS} company addresses, separated by commas.`
            : `Up to ${MAX_RECIPIENTS} addresses, separated by commas. Only the driver's address on this statement or a company address is accepted.`}
        />
        {canSendFull && (
          <label htmlFor={`${formId}-full`} className="flex items-start gap-2 text-sm text-charcoal">
            <input id={`${formId}-full`} type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-primary)]" />
            <span>Send the copy with full NRICs (insurer copy) — company addresses only</span>
          </label>
        )}
        <Textarea id={`${formId}-note`} label="Note" rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional message in the email" />
        {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
      </form>
    </Modal>
  );
}
