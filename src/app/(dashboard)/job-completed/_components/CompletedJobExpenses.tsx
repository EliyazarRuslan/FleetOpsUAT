'use client';

import { DASH, moneyOrDash } from './completedJobDetail.format';
import type { ReportExpenseRow } from './completedJobDetail.types';

const ROLE_LABEL: Record<NonNullable<ReportExpenseRow['forVehicle']>, string> = {
  USER: '(user)',
  REPLACEMENT: '(replacement)',
};

const yesNo = (v: boolean): string => (v ? 'Yes' : 'No');

/** Vehicle expenses filed on the mobile form — one line per receipt, keyed by plate. */
export default function CompletedJobExpenses({ rows }: { rows: ReportExpenseRow[] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-2xs uppercase tracking-label text-neutral-400">
          <th className="pb-1.5 font-semibold">Type</th>
          <th className="pb-1.5 font-semibold">Amount</th>
          <th className="pb-1.5 font-semibold">Vehicle</th>
          <th className="pb-1.5 font-semibold">Billable</th>
          <th className="pb-1.5 font-semibold">CCR claim</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-neutral-100">
        {rows.map((r, i) => (
          <tr
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- filed JSON rows carry no id; two identical receipts are legitimately distinct rows and the list never reorders
            key={`${r.type}-${r.amount}-${r.vehicleNumber ?? ''}-${i}`}
            className="text-neutral-800"
          >
            <td className="py-1.5 pr-2">{r.type}</td>
            <td className="py-1.5 pr-2 tabular-nums">{moneyOrDash(r.amount)}</td>
            <td className="py-1.5 pr-2">
              {r.vehicleNumber ? (
                <span className="inline-flex items-baseline gap-1">
                  <span className="font-mono font-semibold">{r.vehicleNumber}</span>
                  {r.forVehicle && <span className="text-2xs text-neutral-400">{ROLE_LABEL[r.forVehicle]}</span>}
                </span>
              ) : (
                DASH
              )}
            </td>
            <td className="py-1.5 pr-2">{yesNo(r.billableToCustomer)}</td>
            <td className="py-1.5">{yesNo(r.ccrClaim)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
