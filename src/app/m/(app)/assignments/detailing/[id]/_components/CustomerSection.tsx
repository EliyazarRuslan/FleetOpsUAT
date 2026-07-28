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

          <Input
            label="Contact Number"
            inputSize="lg"
            type="tel"
            inputMode="tel"
            value={form.contactNumber}
            readOnly
            placeholder="+65 9XXX XXXX"
          />
        </div>
      </div>
    </CollapsibleSection>
    </>
  );
}
