'use client';

import { useId, useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { modalTitle } from '@/components/ui/dialogClose';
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


/**
 * Place a Fleet Listing vehicle into one of the Vehicle Availability &
 * Replacement registers. The fleet record itself is unchanged.
 */
export default function AssignRegisterModal({ vehicleNumber, isPending, onConfirm, onClose }: Props) {
  const id = useId();
  const [target, setTarget] = useState<RegisterTarget>('pool');
  const [category, setCategory] = useState(UNALLOCATED);
  const [remarks, setRemarks] = useState('');

  const scope = categoryScope(target);
  // Shared hook (60s staleTime) — Long Term has no bands, so fall back to the
  // already-cached pool scope rather than a wasted request.
  const categoriesQuery = usePoolCategories(scope ?? 'pool');
  const categories = categoriesQuery.data ?? [];
  const dirty = target !== 'pool' || category !== UNALLOCATED || remarks.trim() !== '';

  const changeTarget = (next: RegisterTarget) => {
    setTarget(next);
    setCategory(UNALLOCATED);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={modalTitle('Add to availability / replacement', vehicleNumber)}
      description="Adds the vehicle to the chosen register in Vehicle Availability & Replacement. The fleet record is unchanged."
      dirty={dirty && !isPending}
      footer={<ModalFooter primaryLabel="Assign" loading={isPending} onPrimary={() => onConfirm({ target, category: category || null, remarks })} />}
    >
      <div className="space-y-3">
        <Select
          id={`${id}-register`}
          label="Register"
          value={target}
          onChange={(e) => changeTarget(e.target.value as RegisterTarget)}
          options={REGISTER_TARGETS.map((t) => ({ value: t.value, label: t.label }))}
        />
        {scope !== null && (
          <div>
            <Select
              id={`${id}-category`}
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={categoriesQuery.isLoading}
              options={[{ value: UNALLOCATED, label: 'Unallocated' }, ...categories.map((c) => ({ value: c.name, label: c.name }))]}
            />
            {categoriesQuery.isError && (
              <p className="mt-1 text-xs text-[var(--status-danger-fg)]">Categories unavailable — vehicle will be Unallocated.</p>
            )}
          </div>
        )}
        <Textarea id={`${id}-remarks`} label="Remarks" value={remarks} onChange={(e) => setRemarks(e.target.value)} rows={2} maxLength={1000} />
      </div>
    </Modal>
  );
}
