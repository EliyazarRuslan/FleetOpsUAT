'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { modalTitle } from '@/components/ui/dialogClose';
import Select from '@/components/ui/Select';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { toast } from '@/components/ui/Toast';
import { postIntake } from './postIntake';
import {
  CLASSIFICATION_OPTIONS,
  URGENCY_OPTIONS,
  type Classification,
  type Intake,
  type Urgency,
} from './types';

interface ClassifyModalProps {
  intake: Intake;
  onClose: () => void;
  onSaved: () => void;
}

const FORM_ID = 'classify-intake-form';

/** Urgency is fixed for OPEN_RENTAL (URGENT) and SELF_COLLECT (NON_URGENT). */
const URGENCY_LOCKED: Partial<Record<Classification, Urgency>> = {
  OPEN_RENTAL: 'URGENT',
  SELF_COLLECT: 'NON_URGENT',
};

function urgencyAfter(next: Classification, urgency: Urgency): Urgency {
  if (next === 'RECOVERY') return 'URGENT';
  if (next !== 'NON_RECOVERY' && urgency === 'APPOINTMENT') return 'NON_URGENT';
  return urgency;
}

export default function ClassifyModal({ intake, onClose, onSaved }: ClassifyModalProps) {
  const initialClass = intake.classification ?? 'RECOVERY';
  const initialUrgency = intake.urgency ?? 'URGENT';
  const [classification, setClassification] = useState<Classification>(initialClass);
  const [urgency, setUrgency] = useState<Urgency>(initialUrgency);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const lockedUrgency = URGENCY_LOCKED[classification];
  const urgencyOptions =
    classification === 'NON_RECOVERY'
      ? URGENCY_OPTIONS
      : URGENCY_OPTIONS.filter((o) => o.value !== 'APPOINTMENT');
  const dirty = classification !== initialClass || urgency !== initialUrgency;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      await postIntake(
        `/api/call-intakes/${intake.id}/classify`,
        lockedUrgency ? { classification } : { classification, urgency },
        'Failed to classify',
      );
      toast.success('Intake classified');
      onSaved();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to classify';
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
      title={modalTitle('Classify intake', intake.vehicle_number)}
      size="sm"
      dirty={dirty && !submitting}
      footer={<ModalFooter primaryLabel="Classify" form={FORM_ID} loading={submitting} />}
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4">
        <Select
          label="Classification"
          required
          value={classification}
          onChange={(e) => {
            const next = e.target.value as Classification;
            setClassification(next);
            setUrgency(urgencyAfter(next, urgency));
          }}
          options={CLASSIFICATION_OPTIONS}
        />

        {lockedUrgency ? (
          <p className="text-xs text-neutral-500">
            Urgency is fixed to <span className="font-medium">{URGENCY_OPTIONS.find((o) => o.value === lockedUrgency)?.label}</span> for this
            classification.
          </p>
        ) : (
          <Select
            label="Urgency"
            required
            value={urgency}
            onChange={(e) => setUrgency(e.target.value as Urgency)}
            options={urgencyOptions}
          />
        )}

        {formError && <ErrorInlineAlert message={formError} />}
      </form>
    </Modal>
  );
}
