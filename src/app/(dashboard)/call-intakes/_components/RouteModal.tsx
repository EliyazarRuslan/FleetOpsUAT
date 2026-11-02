'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { NON_RECOVERY_JOB_TYPES, type Intake } from './types';

interface RouteModalProps {
  intake: Intake;
  onClose: () => void;
  onRouted: () => void;
}

const JOB_TYPE_OPTIONS = NON_RECOVERY_JOB_TYPES.map((t) => ({
  label: t.replaceAll('_', ' '),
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
  OPEN_RENTAL: 'an Open Rental handoff job',
  SELF_COLLECT: 'a Self-Collect prep job',
};

export default function RouteModal({ intake, onClose, onRouted }: RouteModalProps) {
  const [jobType, setJobType] = useState<string>('SERVICING');
  const [incidentType, setIncidentType] = useState('BREAKDOWN');
  const [towRequired, setTowRequired] = useState('no');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const classification = intake.classification;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {};
      if (classification === 'NON_RECOVERY') payload.jobType = jobType;
      if (classification === 'RECOVERY') {
        payload.incidentType = incidentType;
        payload.towRequired = towRequired === 'yes';
      }

      const res = await fetch(`/api/call-intakes/${intake.id}/route-to-downstream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error ?? `Failed to route (HTTP ${res.status})`);
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        const msg = json?.error ?? `Failed to route (HTTP ${res.status})`;
        setFormError(msg);
        toast.error(msg);
        return;
      }
      const downstream = json.data?.downstream;
      toast.success(
        downstream?.existing
          ? `Already routed to ${downstream.type} ${downstream.id}`
          : `Routed to ${downstream?.type ?? 'downstream'} ${downstream?.id ?? ''}`,
      );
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
    <Modal open onClose={onClose} title="Route to Downstream" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm text-neutral-600">
          Creates {DOWNSTREAM_LABEL[classification ?? ''] ?? 'a downstream record'} from this{' '}
          <span className="font-medium">{classification?.replaceAll('_', ' ')}</span> intake.
        </p>

        {classification === 'NON_RECOVERY' && (
          <Select
            label="Job Type"
            required
            value={jobType}
            onChange={(e) => setJobType(e.target.value)}
            options={JOB_TYPE_OPTIONS}
          />
        )}

        {classification === 'RECOVERY' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Incident Type"
              value={incidentType}
              onChange={(e) => setIncidentType(e.target.value)}
              options={INCIDENT_OPTIONS}
            />
            <Select
              label="Tow Required"
              value={towRequired}
              onChange={(e) => setTowRequired(e.target.value)}
              options={TOW_OPTIONS}
            />
          </div>
        )}

        {formError && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{formError}</p>}

        <div className="flex gap-3 justify-end pt-3 border-t border-neutral-100">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            {submitting ? 'Routing...' : 'Route'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
