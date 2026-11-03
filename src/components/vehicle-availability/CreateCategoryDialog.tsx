'use client';

import { useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import { toast } from '@/components/ui/Toast';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { CATEGORY_NAME_MAX, categoryNameError } from './categoryName';

interface CreateCategoryDialogProps {
  open: boolean;
  onClose: () => void;
  /** Category scope: 'pool' (Replacement pool) or an availability source tab. */
  scope: string;
}

async function postCategory(name: string, scope: string): Promise<void> {
  const res = await fetch('/api/pool-categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, scope }),
  });
  if (!res.ok) {
    const err: { error?: string } = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Create failed');
  }
  const json: { success?: boolean; error?: string } = await res.json().catch(() => ({}));
  if (!json.success) throw new Error(json.error || 'Create failed');
}

function CreateCategoryForm({ onClose, scope }: Omit<CreateCategoryDialogProps, 'open'>) {
  const formId = useId();
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const queryClient = useQueryClient();
  const { data: categories } = usePoolCategories(scope);
  const error = categoryNameError(name, (categories ?? []).map((c) => c.name));

  const create = useMutation({
    mutationFn: (value: string) => postCategory(value, scope),
    onSuccess: (_data, value) => {
      toast.success(`Category "${value}" created`);
      void queryClient.invalidateQueries({ queryKey: ['pool-categories'] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Create category"
      description="Vehicles can then be grouped under it."
      dirty={name.trim() !== ''}
      footer={
        <ModalFooter
          primaryLabel="Create category"
          form={formId}
          loading={create.isPending}
          disabled={Boolean(error)}
          primaryTitle={error ?? undefined}
        />
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (!error) create.mutate(name.trim());
        }}
      >
        <Input
          label="Category name"
          required
          maxLength={CATEGORY_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => setTouched(true)}
          error={touched && name.trim() ? error ?? undefined : undefined}
          hint="Not a status name, so bands and statuses never look alike."
          placeholder="e.g. MPV"
        />
      </form>
    </Modal>
  );
}

/** In-app "Create category" dialog (replaces window.prompt). */
export default function CreateCategoryDialog({ open, onClose, scope }: CreateCategoryDialogProps) {
  if (!open) return null;
  return <CreateCategoryForm onClose={onClose} scope={scope} />;
}
