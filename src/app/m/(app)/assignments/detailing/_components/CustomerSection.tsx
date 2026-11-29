import Input from '@/components/ui/Input';
import ContactLinks from '@/components/mobile/ContactLinks';
import { splitContacts } from '@/lib/contacts';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import type { FormState, SetField } from './types';

interface CustomerSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
}

export default function CustomerSection({ form, set, locked, view }: CustomerSectionProps) {
  // Tap-to-call stays one tap away while the section is closed.
  const callPeek = splitContacts(form.contactNumber).length > 0 ? <ContactLinks value={form.contactNumber} /> : null;
  return (
    <>
      <DetailingFormSection id="customer" view={view} peek={callPeek}>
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
            label="Customer name"
            inputSize="lg"
            value={form.userName}
            readOnly
            placeholder="Customer name"
          />

          <div className="flex flex-col gap-1.5">
            <span className="label-th">Contact Number</span>
            <ContactLinks value={form.contactNumber} />
          </div>
        </div>
      </div>
    </DetailingFormSection>
    </>
  );
}
