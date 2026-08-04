import Input from '@/components/ui/Input';
import CollapsibleSection from './CollapsibleSection';
import type { FormState, SetField } from './types';

interface CustomerSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
}

export default function CustomerSection({ form, set, locked }: CustomerSectionProps) {
  return (
    <>
      <CollapsibleSection title="Customer">
      <div className="flex flex-col gap-4">
        <Input
          label="Company"
          inputSize="lg"
          value={form.company}
          onChange={(e) => set('company', e.target.value)}
          readOnly={locked}
          placeholder="Company name"
        />

        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Customer Name"
            inputSize="lg"
            value={form.userName}
            readOnly
            placeholder="Customer name"
          />

          <div className="flex flex-col gap-1.5">
            <span className="label-th">Contact Number</span>
            {form.contactNumber ? (
              <a
                href={`tel:${form.contactNumber.replace(/[^+\d]/g, '')}`}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-charcoal)] px-3.5 text-sm font-semibold text-white transition-transform duration-200 active:scale-[0.98]"
              >
                <svg
                  className="size-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                </svg>
                {form.contactNumber}
              </a>
            ) : (
              <div className="flex h-10 w-full items-center rounded-lg border border-neutral-200 bg-neutral-50 px-3.5 text-sm text-neutral-400">
                No contact number
              </div>
            )}
          </div>
        </div>
      </div>
    </CollapsibleSection>
    </>
  );
}
