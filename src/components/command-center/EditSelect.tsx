'use client';

export interface EditSelectProps {
  value: string;
  jobId: string;
  field: string;
  options: { value: string; label: string }[];
  onSave: (id: string, key: string, val: string) => void;
  placeholder?: string;
}

/**
 * Inline select dropdown for Command Center expanded detail fields where
 * input is constrained to a short enum (e.g. Yes/No).
 */
export default function EditSelect({ value, jobId, field, options, onSave, placeholder = '—' }: EditSelectProps) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => {
        const next = e.target.value;
        if (next !== value) onSave(jobId, field, next);
      }}
      aria-label={`Edit ${field}`}
      className="interactive inline-block h-6 min-w-[4.5rem] rounded border border-neutral-200 bg-white px-1.5 py-0 text-xs leading-none text-charcoal hover:border-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
