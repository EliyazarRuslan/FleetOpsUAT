'use client';

import { SERVICE_TYPE_LABEL, SERVICE_TYPES, type ServiceType } from '@/lib/limousineTrip';

interface ServiceTypeFieldProps {
  value: ServiceType | '';
  onChange: (value: ServiceType) => void;
}

/** Type of service: Disposal XOR Transfer. */
export default function ServiceTypeField({ value, onChange }: ServiceTypeFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span id="lj-service-type" className="label-th">
        Type of service
        <span className="ml-1 text-[var(--color-danger)]">*</span>
      </span>
      <div role="radiogroup" aria-labelledby="lj-service-type" aria-required="true" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
        {SERVICE_TYPES.map((opt, i) => {
          const selected = value === opt;
          return (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(opt)}
              className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${selected ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}
            >
              {SERVICE_TYPE_LABEL[opt]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
