'use client';

import { useId, useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Textarea from '@/components/ui/textarea';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { incidentApi } from '../../../_lib/incidentApi';
import { groupName, type StatementPerson } from './statementModel';

interface RevealNricDialogProps {
  caseId: string;
  reportId: string;
  person: StatementPerson;
  onClose: () => void;
  /** Refetch after the audited reveal (it adds a case history entry). */
  refresh: () => Promise<void>;
}

const REASON_MAX = 500;

function RevealedValue({ nric }: { nric: string }) {
  return (
    <div className="space-y-2">
      <p className="label-th">Full NRIC</p>
      {/* polish-allow:uppercase Space the revealed NRIC for transcription. */}
      <p className="select-all font-mono text-2xl font-semibold tracking-wider text-ink" aria-live="polite">{nric}</p>
      <p className="text-xs text-neutral-500">It is hidden again when you close this dialog. Do not copy it into notes or messages.</p>
    </div>
  );
}

/**
 * Audited NRIC reveal. Mount it only while open: the clear value lives in
 * this component's state and is dropped when it unmounts. Never logged.
 */
export default function RevealNricDialog({ caseId, reportId, person, onClose, refresh }: RevealNricDialogProps) {
  const formId = useId();
  const [reason, setReason] = useState('');
  const [nric, setNric] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason.trim() || !person.target) { setError('Say why you need the full NRIC'); return; }
    setBusy(true);
    setError(null);
    try {
      const result = await incidentApi.reveal(caseId, reportId, person.target, reason.trim());
      setNric(result.nric);
      await refresh();
    } catch (err) {
      setError(plainErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const who = `${groupName(person.group)} · ${person.name}`;
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Reveal NRIC"
      description={who}
      dirty={nric === null && reason.trim() !== ''}
      footer={nric === null
        ? <ModalFooter primaryLabel="Reveal" form={formId} loading={busy} disabled={!reason.trim()} />
        : <ModalFooter primaryLabel="Done" onPrimary={onClose} showCancel={false} />}
    >
      {nric === null ? (
        <form id={formId} onSubmit={submit} noValidate className="space-y-3">
          <p className="text-sm text-neutral-600">
            Masked as <span className="font-mono">{person.nricMasked}</span>. Each reveal is recorded with your name and reason.
          </p>
          <Textarea id={`${formId}-reason`} label="Reason" required rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Insurer asked to confirm the third party's identity" />
          {error && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
        </form>
      ) : (
        <RevealedValue nric={nric} />
      )}
    </Modal>
  );
}
