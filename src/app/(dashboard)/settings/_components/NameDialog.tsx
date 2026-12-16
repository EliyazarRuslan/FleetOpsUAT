'use client';

import { useId, useState, type ReactNode } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Input from '@/components/ui/Input';
import { nameDraft } from './nameDraft';

interface NameDialogProps {
  open: boolean;
  onClose: () => void;
  /** "Add workshop" / "Rename workshop". */
  title: string;
  description?: ReactNode;
  /** Field label, sentence case. */
  label: string;
  placeholder?: string;
  /** The current name when editing; empty when adding. */
  initial?: string;
  minLength?: number;
  maxLength?: number;
  /** polish-allow:uppercase Salesperson names are stored in uppercase. */
  uppercase?: boolean;
  primaryLabel: string;
  saving: boolean;
  /** Save error from the server; the dialog stays open so the name isn't lost. */
  error?: string | null;
  onSubmit: (name: string) => void;
}

/**
 * The add / edit dialog shared by the one-field Settings lists (Workshops,
 * Job types, Salespersons). Render it with a `key` per open row (see
 * `nameDialogKey`) so each open starts from that row's name.
 */
export default function NameDialog({
  open, onClose, title, description, label, placeholder, initial = '', minLength = 1, maxLength = 100,
  // polish-allow:uppercase Salesperson name option.
  uppercase = false, primaryLabel, saving, error, onSubmit,
}: NameDialogProps) {
  const [value, setValue] = useState(initial);
  const formId = useId();
  const hintId = useId();
  const draft = nameDraft(value, initial, minLength);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={title}
      description={description}
      dirty={!saving && draft.dirty}
      footer={
        <ModalFooter
          form={formId}
          primaryLabel={primaryLabel}
          loading={saving}
          disabled={!draft.canSubmit}
          primaryDescribedBy={draft.hint ? hintId : undefined}
          hint={draft.hint ? <p id={hintId} aria-live="polite" className="text-xs text-neutral-500">{draft.hint}</p> : undefined}
        />
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.canSubmit && !saving) onSubmit(draft.trimmed);
        }}
      >
        <Input
          label={label}
          required
          value={value}
          // polish-allow:uppercase Normalise the stored salesperson name.
          onChange={(e) => setValue(uppercase ? e.target.value.toUpperCase() : e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          error={error ?? undefined}
          // polish-allow:uppercase Show the stored case while typing a name.
          className={uppercase ? '[&_input]:uppercase' : undefined}
        />
      </form>
    </Modal>
  );
}
