'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import Select from '@/components/ui/Select';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { toast } from '@/components/ui/Toast';
import { postIntake } from './postIntake';
import { CLASSIFICATION_OPTIONS, NON_RECOVERY_JOB_TYPES, type Intake } from './types';

interface RouteModalProps {
  intake: Intake;
  onClose: () => void;
  onRouted: () => void;
}

interface Downstream { type?: string; id?: string; existing?: boolean }

const FORM_ID = 'route-intake-form';

function sentence(code: string): string {
  const words = code.replaceAll('_', ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const JOB_TYPE_OPTIONS = NON_RECOVERY_JOB_TYPES.map((t) => ({
  label: t === 'LTA_INSPECTION' || t === 'QC_INSPECTION' ? `${t.slice(0, t.indexOf('_'))} inspection` : sentence(t),
  value: t,
}));

const INCIDENT_OPTIONS = [
  { label: 'Breakdown', value: 'BREAKDOWN' },
  { label: 'Accident', value: 'ACCIDENT' },
];

const TOW_OPTIONS = [
  { label: 'No', value: 'no' },
  { label: 'Yes', value: 'yes' },
];

const DOWNSTREAM_LABEL: Record<string, string> = {
  RECOVERY: 'a breakdown case',
  NON_RECOVERY: 'a job',
  OPEN_RENTAL: 'an open rental handoff job',
  SELF_COLLECT: 'a self-collect prep job',
};

function routedMessage(d: Downstream | undefined): string {
  if (d?.existing) return `Already routed to ${d.type} ${d.id}`;
  return `Routed to ${d?.type ?? 'downstream'} ${d?.id ?? ''}`.trim();
}

export default function RouteModal({ intake, onClose, onRouted }: RouteModalProps) {
  const [jobType, setJobType] = useState<string>('SERVICING');
  const [incidentType, setIncidentType] = useState('BREAKDOWN');
  const [towRequired, setTowRequired] = useState('no');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const classification = intake.classification;
  const classLabel = CLASSIFICATION_OPTIONS.find((o) => o.value === classification)?.label ?? 'unclassified';
  const dirty = jobType !== 'SERVICING' || incidentType !== 'BREAKDOWN' || towRequired !== 'no';

  function payload(): Record<string, unknown> {
    if (classification === 'NON_RECOVERY') return { jobType };
    if (classification === 'RECOVERY') return { incidentType, towRequired: towRequired === 'yes' };
    return {};
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const data = await postIntake<{ downstream?: Downstream }>(
        `/api/call-intakes/${intake.id}/route-to-downstream`,
        payload(),
        'Failed to route',
      );
      toast.success(routedMessage(data?.downstream));
      onRouted();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to route';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={modalTitle('Route intake', intake.vehicle_number)}
      size="sm"
      dirty={dirty && !submitting}
      footer={<ModalFooter primaryLabel="Route" form={FORM_ID} loading={submitting} />}
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-neutral-600">
          Creates {DOWNSTREAM_LABEL[classification ?? ''] ?? 'a downstream record'} from this{' '}
          <span className="font-medium">{classLabel.toLowerCase()}</span> intake.
        </p>

        {classification === 'NON_RECOVERY' && (
          <Select
            label="Job type"
            required
            value={jobType}
            onChange={(e) => setJobType(e.target.value)}
            options={JOB_TYPE_OPTIONS}
          />
        )}

        {classification === 'RECOVERY' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Incident type"
              value={incidentType}
              onChange={(e) => setIncidentType(e.target.value)}
              options={INCIDENT_OPTIONS}
            />
            <Select
              label="Tow required"
              value={towRequired}
              onChange={(e) => setTowRequired(e.target.value)}
              options={TOW_OPTIONS}
            />
          </div>
        )}

        {formError && <ErrorInlineAlert message={formError} />}
      </form>
    </Modal>
  );
}
