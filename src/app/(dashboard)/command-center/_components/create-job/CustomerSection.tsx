'use client';

import AddressFields from '../AddressFields';
import ContactListInput from '@/components/ui/ContactListInput';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import JobTextField from './JobTextField';
import { INPUT_CLS, LABEL_CLS, type FormSectionProps } from './formStyles';
import { sectionStyles } from './sectionStyles';

/** Customer card: company, driver, contact, address, email. Same fields on Add and Edit. */
export default function CustomerSection({ form, set, idPrefix = 'cj', layout }: FormSectionProps) {
  const id = (k: string) => `${idPrefix}-${k}`;
  const cls = sectionStyles(layout);
  return (
    <section className={cls.section} aria-labelledby={id('sec-customer')}>
      <h3 id={id('sec-customer')} className={cls.title}>Customer</h3>
      <div className={`${cls.gridTop} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3`}>
        {/* Company comes from the customer master; the fleet lookup may fill a
            name that is not on it yet, so an explicit "Use 'x'" row stays. */}
        <LookupCombobox
          kind="customer"
          id={id('company')}
          label="Company"
          pickNoun="company"
          value={form.company || ''}
          onChange={(v) => set('company', v)}
          placeholder="Search customer"
        />
        <JobTextField id={id('username')} label="Customer name (driver)" value={form.username} onChange={(v) => set('username', v)} />
        <ContactListInput
          idPrefix={idPrefix}
          value={form.contactNumber || ''}
          onChange={(v) => set('contactNumber', v)}
          inputClassName={INPUT_CLS}
          labelClassName={LABEL_CLS}
        />
        <AddressFields
          idPrefix={idPrefix}
          address={form.address || ''}
          onAddressChange={(v) => set('address', v)}
          inputCls={INPUT_CLS}
          labelCls={LABEL_CLS}
        />
        <JobTextField id={id('userEmail')} label="User email" type="email" value={form.userEmail} onChange={(v) => set('userEmail', v)} />
      </div>
    </section>
  );
}
