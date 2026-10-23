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
  onClose: () => void;
  onSent: (sentTo: string[]) => void;
  refresh: () => Promise<void>;
}

const NOTE_MAX = 500;

/** Email the signed statement PDF to 1–3 allowed addresses. Mounted only while open. */
export default function EmailStatementDialog({ caseId, reportId, driverEmail, onClose, onSent, refresh }: EmailStatementDialogProps) {
  const formId = useId();
  const [to, setTo] = useState(driverEmail ?? '');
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
      const result = await incidentApi.email(caseId, reportId, parsed.to, note.trim() || undefined);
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
      description="The PDF shows full NRICs, so it can only go to approved addresses."
      dirty={note.trim() !== '' || to !== (driverEmail ?? '')}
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
          hint={`Up to ${MAX_RECIPIENTS} addresses, separated by commas. Only the driver's address on this statement or a company address is accepted.`}
        />
        <Textarea id={`${formId}-note`} label="Note" rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional message in the email" />
        {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
      </form>
    </Modal>
  );
}
