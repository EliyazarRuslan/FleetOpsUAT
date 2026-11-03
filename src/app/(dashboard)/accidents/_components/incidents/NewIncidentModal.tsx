'use client';

import { useId, useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { DateTimeField } from '@/components/ui/form/DateField';
import { nowSgDateTimeInput } from '@/components/ui/form/dateValues';
import { plainErrorMessage } from '@/components/ui/errorMessage';
import { datetimeValue } from '@/lib/accidents/casePatch';
import { optionsOf, SEVERITY_LABELS } from '@/lib/accidents/labels';
import { incidentApi } from '../../_lib/incidentApi';

interface Props {
  open: boolean;
  onClose: () => void;
  onCreated: (caseId: string) => void;
}

const SEVERITY_OPTIONS = [{ label: 'Not assessed yet', value: '' }, ...optionsOf(SEVERITY_LABELS)];
const EMPTY = { vehicleNo: '', severity: '', accidentAt: '', driverName: '', rentalAgreementNo: '', description: '' };
type Draft = typeof EMPTY;

/** Only filled fields; the accident time goes as an ISO instant (SGT picker value). */
function body(d: Draft): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(d)) if (v.trim()) out[k] = v.trim();
  if (out.accidentAt) out.accidentAt = datetimeValue(out.accidentAt).toISOString();
  return out;
}

/** Office path: open an incident case (plate, severity, when, who). Statements are added on the case. */
export default function NewIncidentModal({ open, onClose, onCreated }: Props) {
  const formId = useId();
  const [draft, setDraft] = useState<Draft>(() => ({ ...EMPTY, accidentAt: nowSgDateTimeInput() }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const put = (key: keyof Draft) => (value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.vehicleNo.trim()) { setError('Enter the vehicle no.'); return; }
    setBusy(true);
    setError(null);
    try {
      const out = await incidentApi.create(body(draft));
      setDraft({ ...EMPTY, accidentAt: nowSgDateTimeInput() });
      onCreated(out.id);
    } catch (err) {
      setError(plainErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New incident"
      description="Opens an incident case with the next ACC number. Add the statement on the case."
      size="md"
      dirty={draft.vehicleNo.trim() !== '' || draft.description.trim() !== ''}
      footer={<ModalFooter primaryLabel="Open case" form={formId} loading={busy} />}
    >
      <form id={formId} onSubmit={submit} noValidate className="space-y-4">
        <Input id={`${formId}-plate`} label="Vehicle no." required value={draft.vehicleNo} onChange={(e) => put('vehicleNo')(e.target.value.toUpperCase())} autoComplete="off" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select id={`${formId}-severity`} label="Severity" options={SEVERITY_OPTIONS} value={draft.severity} onChange={(e) => put('severity')(e.target.value)} />
          <DateTimeField id={`${formId}-at`} label="Accident date and time" value={draft.accidentAt} onChange={put('accidentAt')} />
          <Input id={`${formId}-driver`} label="Driver" value={draft.driverName} onChange={(e) => put('driverName')(e.target.value)} />
          <Input id={`${formId}-ra`} label="Rental agreement no." value={draft.rentalAgreementNo} onChange={(e) => put('rentalAgreementNo')(e.target.value)} />
        </div>
        <Textarea id={`${formId}-desc`} label="What happened" rows={3} maxLength={2000} value={draft.description} onChange={(e) => put('description')(e.target.value)} />
        {error && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{error}</p>}
      </form>
    </Modal>
  );
}
