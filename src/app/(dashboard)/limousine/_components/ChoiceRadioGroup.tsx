'use client';

/** A segmented one-of-n choice: role="radiogroup" with role="radio" buttons. */
export default function ChoiceRadioGroup<T extends string | number | boolean>({
  options, value, onChange, className, buttonPadding, label, labelledBy,
}: {
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  /** The group's frame (height, width). */
  className: string;
  /** Horizontal padding of each choice, e.g. "px-3". */
  buttonPadding: string;
  label?: string;
  labelledBy?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} aria-labelledby={labelledBy} className={className}>
      {options.map((opt, i) => (
        <button key={String(opt.value)} type="button" role="radio" aria-checked={value === opt.value} onClick={() => onChange(opt.value)}
          className={`interactive touch-hit inline-flex items-center ${buttonPadding} text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${value === opt.value ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
          {opt.label}
        </button>
      ))}
    </div>
  );
}
