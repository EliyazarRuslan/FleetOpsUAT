'use client';

import { useEffect, useRef, useState } from 'react';
import Dialog from './Dialog';

interface PromptDialogProps {
  isOpen: boolean;
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  initialValue?: string;
  submitLabel?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

function PromptDialogInner({
  title, description, label, placeholder, initialValue = '',
  submitLabel = 'Save', onSubmit, onClose,
}: Omit<PromptDialogProps, 'isOpen'>) {
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- user-editable draft; parent remounts via key prop on open
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (value.trim()) onSubmit(value.trim());
  }

  const titleId = `prompt-${title.replace(/\s+/g, '-').toLowerCase()}`;

  return (
    <Dialog isOpen onClose={onClose} variant="sheet-bottom" ariaLabelledBy={titleId} className="sm:max-w-sm">
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <h3 id={titleId} className="text-base font-semibold text-charcoal">{title}</h3>
          {description && <p className="mt-1 text-xs text-neutral-500">{description}</p>}
        </div>

        <div>
          <label className="label-th" htmlFor={`${titleId}-input`}>{label}</label>
          <input
            id={`${titleId}-input`}
            ref={inputRef}
            aria-label={label}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none"
          />
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!value.trim()}
            className="min-h-[44px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {submitLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export default function PromptDialog({ isOpen, ...props }: PromptDialogProps) {
  if (!isOpen) return null;
  return <PromptDialogInner key={props.initialValue ?? ''} {...props} />;
}
