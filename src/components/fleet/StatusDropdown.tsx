'use client';

import { useState } from 'react';
import { useStatusChange } from '@/hooks/useFleetMutation';
import { STATUS_LABELS } from '@/server/status/transitions';
import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';

// Map fleet status codes to semantic tones backed by --status-*-bg/fg tokens.
const STATUS_TONE: Record<string, StatusTone> = {
  AVAILABLE: 'success',
  REPLACEMENT_OUT: 'warning',
  WORKSHOP: 'danger',
  SHORT_TERM: 'info',
  PENDING_CLOSE: 'warning',
  PENDING_QC: 'info',
  BREAKDOWN: 'danger',
  RESERVED: 'neutral',
};

interface StatusDropdownProps {
  vehicleId: string;
  currentStatus: string | null;
  allowedTransitions?: string[];
}

export default function StatusDropdown({ vehicleId, currentStatus, allowedTransitions }: StatusDropdownProps) {
  const [showForm, setShowForm] = useState(false);
  const [pendingCode, setPendingCode] = useState('');
  const [workshopName, setWorkshopName] = useState('');
  const [notes, setNotes] = useState('');
  const statusMutation = useStatusChange();

  const code = currentStatus ?? 'AVAILABLE';
  const tone = STATUS_TONE[code] ?? 'neutral';
  const label = STATUS_LABELS[code] ?? code;

  const options = (allowedTransitions ?? []).map((opt) => ({ value: opt, label: STATUS_LABELS[opt] ?? opt }));

  function handleSelect(newCode: string) {
    if (['WORKSHOP', 'REPLACEMENT_OUT'].includes(newCode)) {
      setPendingCode(newCode);
      setShowForm(true);
      return;
    }
    statusMutation.mutate({ vehicleId, payload: { code: newCode } });
  }

  function handleSubmitForm(e: React.FormEvent) {
    e.preventDefault();
    statusMutation.mutate(
      {
        vehicleId,
        payload: { code: pendingCode, workshopName: workshopName || null, notes: notes || null },
      },
      {
        onSuccess: () => {
          setShowForm(false);
          setPendingCode('');
          setWorkshopName('');
          setNotes('');
        },
      },
    );
  }

  const triggerBadge = (
    <StatusBadge tone={tone} size="md">
      <span className="uppercase tracking-section">{label}</span>
    </StatusBadge>
  );

  return (
    <>
      <StatusMenu
        value={code}
        trigger={triggerBadge}
        options={options}
        onSelect={handleSelect}
        isLoading={statusMutation.isPending}
        ariaLabel={`Vehicle status: ${label}. Click to change.`}
      />

      {statusMutation.isError && (
        <p className="mt-1 text-xs text-red-500" role="alert">{statusMutation.error.message}</p>
      )}

      <Dialog
        isOpen={showForm}
        onClose={() => { setShowForm(false); setPendingCode(''); }}
        variant="modal"
        ariaLabel={`Set ${STATUS_LABELS[pendingCode] ?? pendingCode}`}
      >
        <form onSubmit={handleSubmitForm} className="p-5 space-y-4">
          <h3 className="text-base font-semibold text-charcoal">
            Move to {STATUS_LABELS[pendingCode] ?? pendingCode}
          </h3>

          {pendingCode === 'WORKSHOP' && (
            <div>
              <label className="label-th">Workshop Name</label>
              <input
                type="text"
                value={workshopName}
                onChange={(e) => setWorkshopName(e.target.value)}
                placeholder="e.g. DPS Pandan"
                className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none"
                autoFocus
              />
            </div>
          )}

          <div>
            <label className="label-th">Notes (optional)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-neutral-200 px-3 py-2 text-sm focus:border-charcoal focus:outline-none"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => { setShowForm(false); setPendingCode(''); }}
            >
              Cancel
            </Button>
            <Button type="submit">Confirm</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
