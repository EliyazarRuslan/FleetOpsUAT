import SectionHeader from '@/components/mobile/SectionHeader';
import ContactListInput from '@/components/ui/ContactListInput';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import type { FormState, SetField } from './types';

interface CustomerSectionProps {
  form: FormState;
  set: SetField;
}

/** CUSTOMER — who the vehicle belongs to and where it is. Company and the PIC
 *  contract holder prefill from the plate lookup and stay editable. */
export default function CustomerSection({ form, set }: CustomerSectionProps) {
  return (
    <>
      <SectionHeader title="Customer" />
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

        <Textarea
          label="Location / Address"
          rows={3}
          value={form.location}
          onChange={(e) => set('location', e.target.value)}
          placeholder="Where is the vehicle?"
        />
      </div>
    </>
  );
}
