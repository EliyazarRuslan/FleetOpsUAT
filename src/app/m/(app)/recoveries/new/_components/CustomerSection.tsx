import ContactListInput from '@/components/ui/ContactListInput';
import Input from '@/components/ui/Input';
import type { FormState, SetField } from './types';

interface CustomerSectionProps {
  form: FormState;
  set: SetField;
}

/** CUSTOMER — who the vehicle belongs to and who to call, plus the job PIC.
 *  Company and the PIC contract holder prefill from the plate lookup and stay
 *  editable. (Where the vehicle is now lives in Situation.) */
export default function CustomerSection({ form, set }: CustomerSectionProps) {
  return (
    <>
      <div className="flex flex-col gap-4">
        <Input
          label="Company"
          inputSize="lg"
          value={form.company}
          onChange={(e) => set('company', e.target.value)}
          placeholder="Company name"
        />

        <Input
          label="Customer Name"
          inputSize="lg"
          value={form.customerName}
          onChange={(e) => set('customerName', e.target.value)}
          placeholder="Customer name"
        />

        <ContactListInput
          idPrefix="rec"
          variant="mobile"
          value={form.customerPhone}
          onChange={(v) => set('customerPhone', v)}
          labelClassName="label-th mb-1.5 block"
        />

        <Input
          label="Job PIC"
          inputSize="lg"
          value={form.jobPic}
          onChange={(e) => set('jobPic', e.target.value)}
          placeholder="Person in charge"
        />
      </div>
    </>
  );
}
