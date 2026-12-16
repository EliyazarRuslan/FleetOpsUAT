'use client';

import { SERVICE_TYPE_LABEL, SERVICE_TYPES, type ServiceType } from '@/lib/limousineTrip';

interface ServiceTypeFieldProps {
  value: ServiceType | '';
  onChange: (value: ServiceType) => void;
}

/** Type of service: Disposal XOR Transfer. */
export default function ServiceTypeField({ value, onChange }: ServiceTypeFieldProps) {
  return (
    <section aria-labelledby="lj-service-type" className="grid content-start gap-2 rounded-lg border border-[var(--color-warm-border)] p-3">
      <h3 id="lj-service-type" className="text-xs font-semibold text-ink">Service Type<span className="ml-1 text-[var(--status-danger-fg)]">*</span></h3>
      <div role="radiogroup" aria-labelledby="lj-service-type" aria-required="true" className="grid w-full grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
        {SERVICE_TYPES.map((opt) => {
          const selected = value === opt;
          return (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange(opt)}
              className={`interactive touch-hit rounded-md px-2 py-1.5 text-xs font-semibold ${selected ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'text-neutral-700 hover:bg-neutral-50'}`}
            >
              {SERVICE_TYPE_LABEL[opt]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
