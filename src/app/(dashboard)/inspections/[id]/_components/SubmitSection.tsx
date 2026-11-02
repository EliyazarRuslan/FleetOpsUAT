'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import { statusLabel, statusTone } from '../../_lib/badges';
import { PHOTO_SLOTS, type InspectionData } from './types';

// --- Section: Submit ---

export default function SubmitSection({
  data,
  onSubmit,
  submitting,
  submitError,
  isEditable,
}: {
  data: InspectionData;
  onSubmit: () => void;
  submitting: boolean;
  submitError: string;
  isEditable: boolean;
}) {
  const photoCount = data.photos.length;
  const checklistFields = [
    data.exterior_condition,
    data.interior_condition,
    data.functionality_check,
    data.tire_condition,
    data.safety_equipment,
  ];
  const checklistFilled = checklistFields.filter(Boolean).length;
  const hasMileage = data.mileage_reading != null;
  const hasFuel = !!data.fuel_level;
  const hasInspectorSig = !!data.inspector_signature;

  const canSubmit = hasMileage;

  const completionItems = [
    { label: 'Mileage reading', value: hasMileage ? 'Recorded' : 'Required', ok: hasMileage, required: true },
    { label: 'Photos captured', value: `${photoCount}/${PHOTO_SLOTS.length}`, ok: photoCount > 0, required: false },
    { label: 'Checklist items', value: `${checklistFilled}/5`, ok: checklistFilled > 0, required: false },
    { label: 'Fuel level', value: hasFuel ? 'Recorded' : 'Optional', ok: hasFuel, required: false },
    { label: 'Inspector signature', value: hasInspectorSig ? 'Signed' : 'Optional', ok: hasInspectorSig, required: false },
    { label: 'Damages recorded', value: String(data.damages.length), ok: true, required: false },
  ];

  if (!isEditable) {
    return (
      <section className="card p-5">
        <h2 className="mb-4 text-sm font-semibold text-ink">Inspection Submitted</h2>
        <p className="text-sm font-medium text-neutral-500">
          This inspection has been submitted and is no longer editable.
          Current status:{' '}
          <StatusBadge tone={statusTone(data.status)} size="sm">
            {statusLabel(data.status)}
          </StatusBadge>
        </p>
      </section>
    );
  }

  return (
    <section className="card p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-ink">Submit Inspection</h2>
        <p className="mt-0.5 text-xs text-neutral-500">Review completion status before submitting</p>
      </div>
      <div className="space-y-4">
        <div className="space-y-2">
          {completionItems.map((item) => (
            <div key={item.label} className="flex items-center justify-between py-2 border-b border-neutral-100 last:border-0">
              <span className="text-sm font-medium text-neutral-700">{item.label}</span>
              <div className="flex items-center gap-2">
                <span className={`text-sm font-semibold ${item.ok ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-warning-fg)]'}`}>
                  {item.value}
                </span>
                {item.ok ? (
                  <svg className="size-5 text-[var(--status-success-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                ) : (
                  <svg className="size-5 text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.268 16.5c-.77.833.192 2.5 1.732 2.5z" />
                  </svg>
                )}
              </div>
            </div>
          ))}
        </div>

        {!canSubmit && (
          <div className="p-3 bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] rounded-lg text-sm font-medium text-[var(--status-warning-fg)]">
            Please record the mileage reading before submitting.
          </div>
        )}

        {submitError && (
          <div className="p-3 bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-lg text-sm font-medium text-[var(--status-danger-fg)]">
            {submitError}
          </div>
        )}

        <Button onClick={onSubmit} loading={submitting} disabled={!canSubmit} size="lg" className="w-full">
          Submit Inspection
        </Button>
      </div>
    </section>
  );
}
