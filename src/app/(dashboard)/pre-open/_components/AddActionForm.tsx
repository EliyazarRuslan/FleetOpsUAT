'use client';

import { useId, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { ACTION_CATEGORIES, LABEL_MAX, type ActionCategory } from '@/lib/preopen/types';
import { CATEGORY_LABEL } from '../_lib/format';

export interface NewAction {
  category: ActionCategory;
  label: string;
}

interface AddActionFormProps {
  pending: boolean;
  /** `after` runs once the add succeeds (on an error the form keeps what was typed). */
  onAdd: (action: NewAction, after: () => void) => void;
}

const CATEGORY_OPTIONS = ACTION_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }));

const isCategory = (v: string): v is ActionCategory => (ACTION_CATEGORIES as readonly string[]).includes(v);

/** "Add action": a manual prep action (category + label, max 300). */
export default function AddActionForm({ pending, onAdd }: AddActionFormProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ActionCategory | ''>('');
  const [label, setLabel] = useState('');
  const ready = category !== '' && label.trim() !== '';

  if (!open) {
    return (
      <div>
        <Button variant="command" size="sm" onClick={() => setOpen(true)}>Add action</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <Select
          id={`${id}-category`}
          label="Category"
          selectSize="sm"
          placeholder="Pick one"
          options={CATEGORY_OPTIONS}
          value={category}
          onChange={(e) => setCategory(isCategory(e.target.value) ? e.target.value : '')}
        />
        <Input
          id={`${id}-label`}
          label="Action"
          inputSize="sm"
          value={label}
          maxLength={LABEL_MAX}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Replace the floor mats"
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="command" size="sm" disabled={pending} onClick={() => setOpen(false)}>Cancel</Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!ready}
          loading={pending}
          onClick={() => {
            if (category === '') return;
            onAdd({ category, label: label.trim() }, () => setOpen(false));
          }}
        >
          Add
        </Button>
      </div>
    </div>
  );
}
