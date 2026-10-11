import AgreementDetail from './AgreementDetail';
import CustomerInfo from './CustomerInfo';
import type { Customer } from './types';

const COL_COUNT = 6;

/** Detail row under an expanded customer: info card + agreements. */
export default function CustomerExpandedRow({ customer, code }: { customer: Customer; code: string | null }) {
  return (
    <tr>
      <td colSpan={COL_COUNT} className="p-0">
        <div className="border-y border-neutral-200 bg-white px-6 py-5">
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="overflow-hidden rounded-lg border border-neutral-200" aria-label="Customer information">
              <h4 className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-semibold text-charcoal">Customer information</h4>
              <CustomerInfo customer={customer} className="space-y-2 px-4 py-3 text-xs" />
            </section>
            <section className="overflow-hidden rounded-lg border border-neutral-200 xl:col-span-2" aria-label="Agreements">
              <h4 className="border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-semibold text-charcoal">
                Active agreements <span className="font-normal tabular-nums text-neutral-500">{customer.agreementCount}</span>
              </h4>
              <div className="px-4 py-3">{code && <AgreementDetail code={code} />}</div>
            </section>
          </div>
        </div>
      </td>
    </tr>
  );
}
