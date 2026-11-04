'use client';

import { useId, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import { QC_FAIL_MAX_ACTIONS, QC_FAIL_NOTE_MIN, qcFailSchema, type QcFailInput } from '@/lib/preopen/actionSchemas';
import { ACTION_CATEGORIES, LABEL_MAX, NOTE_MAX, type ActionCategory } from '@/lib/preopen/types';
import { CATEGORY_LABEL } from '../_lib/format';

export type QcFailDraft = Omit<QcFailInput, 'rowVersion' | 'outcome'>;

interface QcFailFormProps {
  pending: boolean;
  /** `after` runs once the fail is recorded (on an error the form keeps what was typed). */
  onFail: (draft: QcFailDraft, after: () => void) => void;
  onCancel: () => void;
}

interface DraftRow {
  key: number;
  category: ActionCategory | '';
  label: string;
}

/** The same rules as the server (note 10–1000, 1–20 complete action rows), minus the envelope. */
const draftSchema = qcFailSchema.omit({ outcome: true, rowVersion: true });

const CATEGORY_OPTIONS = ACTION_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }));
const isCategory = (v: string): v is ActionCategory => (ACTION_CATEGORIES as readonly string[]).includes(v);
const emptyRow = (key: number): DraftRow => ({ key, category: '', label: '' });

/** QC fail: why it failed plus the actions that go back to prep (QC source, OPEN). */
export default function QcFailForm({ pending, onFail, onCancel }: QcFailFormProps) {
  const id = useId();
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([emptyRow(0)]);
  const nextKey = useRef(1);
  const parsed = draftSchema.safeParse({ note, actions: rows.map(({ category, label }) => ({ category, label })) });
  const patch = (key: number, change: Partial<DraftRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const addRow = () => {
    const key = nextKey.current;
    nextKey.current = key + 1;
    setRows([...rows, emptyRow(key)]);
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-[var(--status-danger-border)] bg-[var(--color-muted-bg)] p-3">
      <Textarea
        id={`${id}-note`}
        label="Why it failed"
        rows={3}
        value={note}
        maxLength={NOTE_MAX}
        onChange={(e) => setNote(e.target.value)}
        placeholder={`At least ${QC_FAIL_NOTE_MIN} characters`}
      />
      <ul aria-label="Actions back to prep" className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={r.key} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
            <Select
              id={`${id}-category-${r.key}`}
              label={`Category ${i + 1}`}
              selectSize="sm"
              placeholder="Pick one"
              options={CATEGORY_OPTIONS}
              value={r.category}
              onChange={(e) => patch(r.key, { category: isCategory(e.target.value) ? e.target.value : '' })}
            />
            <Input
              id={`${id}-label-${r.key}`}
              label={`Action ${i + 1}`}
              inputSize="sm"
              value={r.label}
              maxLength={LABEL_MAX}
              onChange={(e) => patch(r.key, { label: e.target.value })}
              placeholder="e.g. Vacuum the boot again"
            />
            {rows.length > 1 && (
              <Button variant="ghost" size="sm" aria-label={`Remove action ${i + 1}`} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="command" size="sm" disabled={rows.length >= QC_FAIL_MAX_ACTIONS} onClick={addRow}>Add another action</Button>
        <div className="flex gap-2">
          <Button variant="command" size="sm" disabled={pending} onClick={onCancel}>Cancel</Button>
          <Button
            variant="danger"
            size="sm"
            disabled={!parsed.success}
            loading={pending}
            onClick={() => parsed.success && onFail(parsed.data, onCancel)}
          >
            Send back to prep
          </Button>
        </div>
      </div>
    </div>
  );
}
