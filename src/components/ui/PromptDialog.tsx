'use client';

import { useRef, useState } from 'react';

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

/** Small modal for single-field prompts — replaces browser prompt(). Parent should pass key to reset state. */
function PromptDialogInner({
  title, description, label, placeholder, initialValue = '',
  submitLabel = 'Save', onSubmit, onClose,
}: Omit<PromptDialogProps, 'isOpen'>) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (value.trim()) {
      onSubmit(value.trim());
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} aria-hidden />
      <div className="fixed inset-x-0 bottom-0 top-0 sm:inset-0 z-50 flex sm:items-center sm:justify-center sm:p-4" role="dialog" aria-label={title}>
        <div
          className="w-full sm:max-w-sm bg-white shadow-2xl rounded-t-2xl sm:rounded-2xl mt-auto sm:mt-0"
          onClick={(e) => e.stopPropagation()}
        >
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-charcoal">{title}</h3>
              {description && <p className="mt-1 text-xs text-neutral-500">{description}</p>}
            </div>

            <div>
              <label className="label-th">{label}</label>
              <input
                ref={inputRef}
                type="text"
                value={value}
                autoFocus
                onChange={(e) => setValue(e.target.value)}
                placeholder={placeholder}
                className="mt-1 h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-charcoal focus:outline-none"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-neutral-200 px-4 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!value.trim()}
                className="min-h-[40px] rounded-xl bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
              >
                {submitLabel}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}

export default function PromptDialog({ isOpen, ...props }: PromptDialogProps) {
  if (!isOpen) return null;
  // key={initialValue} resets internal state when a different value is passed in
  return <PromptDialogInner key={props.initialValue ?? ''} {...props} />;
}
