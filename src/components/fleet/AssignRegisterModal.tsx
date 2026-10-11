'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import {
  REGISTER_TARGETS,
  categoryScope,
  type AssignRegisterInput,
  type RegisterTarget,
} from './assignRegister';

interface Props {
  vehicleNumber: string;
  isPending: boolean;
  onConfirm: (input: AssignRegisterInput) => void;
  onClose: () => void;
}

const UNALLOCATED = '';

const fieldClass =
  'mt-1 block w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm focus:border-charcoal focus:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

/**
 * Place a Fleet Listing vehicle into one of the Vehicle Availability &
 * Replacement registers. Native selects (styled to match VehicleReturnModal)
 * so the form stays keyboard-native inside the Dialog focus trap.
 */
export default function AssignRegisterModal({ vehicleNumber, isPending, onConfirm, onClose }: Props) {
  const [target, setTarget] = useState<RegisterTarget>('pool');
  const [category, setCategory] = useState(UNALLOCATED);
  const [remarks, setRemarks] = useState('');

  const scope = categoryScope(target);
  // Shared hook (60s staleTime) — Long Term has no bands, so fall back to the
  // already-cached pool scope rather than a wasted request.
  const categoriesQuery = usePoolCategories(scope ?? 'pool');
  const categories = categoriesQuery.data ?? [];

  const changeTarget = (next: RegisterTarget) => {
    setTarget(next);
    setCategory(UNALLOCATED);
  };

  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel={`Assign ${vehicleNumber} to a register`}
      header={
        <h3 className="text-sm font-semibold text-charcoal">Availability / Replacement — {vehicleNumber}</h3>
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={isPending}
            loading={isPending}
            onClick={() => onConfirm({ target, category: category || null, remarks })}
          >
            Assign
          </Button>
        </div>
      }
    >
      <div className="px-6 py-4 space-y-3">
        <p className="text-xs text-neutral-500">
          Adds the vehicle to the chosen register in Vehicle Availability &amp; Replacement. The fleet record is unchanged.
        </p>
        <label className="block text-xs font-medium text-neutral-600">
          Register
          <select
            value={target}
            onChange={(e) => changeTarget(e.target.value as RegisterTarget)}
            className={fieldClass}
          >
            {REGISTER_TARGETS.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </label>
        {scope !== null && (
          <label className="block text-xs font-medium text-neutral-600">
            Category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={fieldClass}
              disabled={categoriesQuery.isLoading}
            >
              <option value={UNALLOCATED}>Unallocated</option>
              {categories.map((c) => (
                <option key={c.name} value={c.name}>{c.name}</option>
              ))}
            </select>
            {categoriesQuery.isError && (
              <span className="mt-1 block text-xs text-red-600">Categories unavailable — vehicle will be Unallocated.</span>
            )}
          </label>
        )}
        <label className="block text-xs font-medium text-neutral-600">
          Remarks
          <textarea
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            rows={2}
            maxLength={1000}
            className={`${fieldClass} resize-y`}
          />
        </label>
      </div>
    </Dialog>
  );
}
