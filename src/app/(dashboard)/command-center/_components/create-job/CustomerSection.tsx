'use client';

import AddressFields from '../AddressFields';
import ContactListInput from '@/components/ui/ContactListInput';
import { CARD_CLS, INPUT_CLS, LABEL_CLS, type FormSectionProps } from './formStyles';

/** Customer card: company, driver, contact, address, email. */
export default function CustomerSection({ form, set }: FormSectionProps) {
  return (
    <section className={CARD_CLS} aria-labelledby="sec-customer">
      <p className="crm-caption">Section</p>
      <h3 id="sec-customer" className="crm-heading mt-1">Customer</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className={LABEL_CLS} htmlFor="cj-company">Company</label>
          <input id="cj-company" value={form.company || ''} onChange={(e) => set('company', e.target.value)} className={INPUT_CLS} />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-username">Customer Name (Driver)</label>
          <input id="cj-username" value={form.username || ''} onChange={(e) => set('username', e.target.value)} className={INPUT_CLS} />
        </div>
        <ContactListInput
          idPrefix="cj"
          value={form.contactNumber || ''}
          onChange={(v) => set('contactNumber', v)}
          inputClassName={INPUT_CLS}
          labelClassName={LABEL_CLS}
        />
        <AddressFields
          idPrefix="cj"
          address={form.address || ''}
          onAddressChange={(v) => set('address', v)}
          inputCls={INPUT_CLS}
          labelCls={LABEL_CLS}
        />
        <div>
          <label className={LABEL_CLS} htmlFor="cj-userEmail">User Email</label>
          <input id="cj-userEmail" value={form.userEmail || ''} onChange={(e) => set('userEmail', e.target.value)} type="email" className={INPUT_CLS} />
        </div>
      </div>
    </section>
  );
}
