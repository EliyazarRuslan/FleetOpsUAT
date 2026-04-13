'use client';

import { useState } from 'react';
import { useStatusChange } from '@/hooks/useFleetMutation';
import { STATUS_LABELS } from '@/server/status/transitions';
import StatusMenu from '@/components/ui/StatusMenu';
import Dialog from '@/components/ui/Dialog';

const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: 'bg-emerald-100 text-emerald-700',
  REPLACEMENT_OUT: 'bg-amber-100 text-amber-700',
  WORKSHOP: 'bg-red-100 text-red-700',
  SHORT_TERM: 'bg-sky-100 text-sky-700',
  PENDING_CLOSE: 'bg-orange-100 text-orange-700',
  PENDING_QC: 'bg-violet-100 text-violet-700',
  BREAKDOWN: 'bg-red-200 text-red-800',
  RESERVED: 'bg-neutral-200 text-neutral-700',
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
  const colorClass = STATUS_COLORS[code] ?? 'bg-neutral-100 text-neutral-600';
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
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${colorClass}`}>
      {label}
    </span>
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
        <p className="mt-1 text-[10px] text-red-500" role="alert">{statusMutation.error.message}</p>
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
            <button
              type="button"
              onClick={() => { setShowForm(false); setPendingCode(''); }}
              className="min-h-[44px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
            >
              Confirm
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
