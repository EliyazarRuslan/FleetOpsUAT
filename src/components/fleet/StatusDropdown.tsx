'use client';

import { useState } from 'react';
import { useStatusChange } from '@/hooks/useFleetMutation';
import { STATUS_LABELS } from '@/server/status/transitions';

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

  // Compute allowed transitions client-side if not provided
  const options = allowedTransitions ?? [];

  function handleSelect(newCode: string) {
    // For transitions that need extra info, show the sub-form
    if (['WORKSHOP', 'REPLACEMENT_OUT'].includes(newCode)) {
      setPendingCode(newCode);
      setShowForm(true);
      return;
    }

    statusMutation.mutate({
      vehicleId,
      payload: { code: newCode },
    });
  }

  function handleSubmitForm() {
    statusMutation.mutate(
      {
        vehicleId,
        payload: {
          code: pendingCode,
          workshopName: workshopName || null,
          notes: notes || null,
        },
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

  if (statusMutation.isPending) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-500">
        <span className="h-3 w-3 animate-spin rounded-full border border-neutral-400 border-t-transparent" />
        Saving...
      </span>
    );
  }

  return (
    <div className="relative">
      {/* Current status + dropdown trigger */}
      <div className="group relative inline-block">
        <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${colorClass}`}>
          {label}
        </span>

        {options.length > 0 && (
          <select
            className="absolute inset-0 cursor-pointer opacity-0"
            value=""
            onChange={(e) => {
              if (e.target.value) handleSelect(e.target.value);
            }}
          >
            <option value="" disabled>
              Change status...
            </option>
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {STATUS_LABELS[opt] ?? opt}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Sub-form for workshop/replacement details */}
      {showForm && (
        <div className="absolute left-0 top-8 z-50 w-64 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg">
          <p className="text-xs font-semibold text-charcoal">
            {STATUS_LABELS[pendingCode] ?? pendingCode}
          </p>
          {pendingCode === 'WORKSHOP' && (
            <input
              type="text"
              value={workshopName}
              onChange={(e) => setWorkshopName(e.target.value)}
              placeholder="Workshop name..."
              className="mt-2 h-8 w-full rounded-lg border border-neutral-200 px-2 text-xs focus:border-charcoal focus:outline-none"
              autoFocus
            />
          )}
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (optional)..."
            rows={2}
            className="mt-2 w-full rounded-lg border border-neutral-200 px-2 py-1.5 text-xs focus:border-charcoal focus:outline-none"
          />
          <div className="mt-2 flex gap-2">
            <button
              onClick={handleSubmitForm}
              className="rounded-lg bg-charcoal px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
            >
              Confirm
            </button>
            <button
              onClick={() => {
                setShowForm(false);
                setPendingCode('');
              }}
              className="rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {statusMutation.isError && (
        <p className="mt-1 text-[10px] text-red-500">{statusMutation.error.message}</p>
      )}
    </div>
  );
}
