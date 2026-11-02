'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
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

/** Urgency is fixed for OPEN_RENTAL (URGENT) and SELF_COLLECT (NON_URGENT). */
const URGENCY_LOCKED: Partial<Record<Classification, Urgency>> = {
  OPEN_RENTAL: 'URGENT',
  SELF_COLLECT: 'NON_URGENT',
};

export default function ClassifyModal({ intake, onClose, onSaved }: ClassifyModalProps) {
  const [classification, setClassification] = useState<Classification>(
    intake.classification ?? 'RECOVERY',
  );
  const [urgency, setUrgency] = useState<Urgency>(intake.urgency ?? 'URGENT');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const lockedUrgency = URGENCY_LOCKED[classification];
  const urgencyOptions =
    classification === 'NON_RECOVERY'
      ? URGENCY_OPTIONS
      : URGENCY_OPTIONS.filter((o) => o.value !== 'APPOINTMENT');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { classification };
      if (!lockedUrgency) payload.urgency = urgency;

      const res = await fetch(`/api/call-intakes/${intake.id}/classify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error ?? `Failed to classify (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const msg = json?.error ?? `Failed to classify (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        return;
      }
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
    <Modal open onClose={onClose} title="Classify Intake" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Select
          label="Classification"
          required
          value={classification}
          onChange={(e) => {
            const next = e.target.value as Classification;
            setClassification(next);
            if (next === 'RECOVERY') setUrgency('URGENT');
            if (next !== 'NON_RECOVERY' && urgency === 'APPOINTMENT') setUrgency('NON_URGENT');
          }}
          options={CLASSIFICATION_OPTIONS}
        />

        {lockedUrgency ? (
          <p className="text-xs text-neutral-500">
            Urgency fixed to <span className="font-medium">{lockedUrgency}</span> for this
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

        {formError && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{formError}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {submitting ? 'Saving...' : 'Classify'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
