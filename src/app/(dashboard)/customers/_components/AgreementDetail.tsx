'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { displaySalesperson, normalizeSalesperson } from '@/lib/salesperson';
import { fmtDate, fmtMoney } from './format';
import type { Agreement } from './types';

export default function AgreementDetail({ code }: { code: string }) {
  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Agreement[] }>({
    queryKey: ['customer-agreements', code],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${code}/agreements`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const agreements = data?.data ?? [];

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load agreements"
        description="The agreements service returned an error. Try again in a moment."
        action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  if (isLoading && !data) return <div className="flex justify-center py-4"><Spinner size="sm" /></div>;

  if (agreements.length === 0) return <p className="text-xs text-neutral-400 italic py-2">No agreement details available</p>;

  return (
    <div className="space-y-3 max-h-96 overflow-y-auto">
      {agreements.map((a, i) => (
        // Agreements without an asset number have no other stable id; the index only breaks that tie.
        // react-doctor-disable-next-line react-doctor/no-array-index-as-key
        <div key={`${a.agreement}-${a.assetNum ?? i}`} className="rounded-lg border border-neutral-200 overflow-hidden">
          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between">
            <h5 className="text-xs font-semibold font-mono text-charcoal">{a.agreement}</h5>
            <div className="flex items-center gap-3 text-xs text-neutral-500">
              <span>{fmtDate(a.startDate)} to {fmtDate(a.endDate)}</span>
              {a.billCycle && <span className="rounded bg-[var(--status-info-bg)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-info-fg)]">{a.billCycle}</span>}
            </div>
          </div>
          <div className="px-4 py-3 space-y-3">
            {/* Vehicle Information */}
            {(a.assetNum || a.assetRegistrationNo || a.vehicleModel || a.vehicleType || a.vehicleClass || a.vehicleLocation) && (
              <div className="rounded-md border border-neutral-200 bg-neutral-50/50 px-3 py-2">
                <p className="label-section text-neutral-500 mb-1.5">Vehicle Information</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-2 text-xs">
                  <div><span className="text-xs text-neutral-500">Vehicle No</span><p className="text-charcoal mt-0.5 font-mono font-semibold">{a.assetNum || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Reg No</span><p className="text-charcoal mt-0.5 font-mono font-semibold">{a.assetRegistrationNo || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Model</span><p className="text-charcoal mt-0.5">{a.vehicleModel || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Type</span><p className="text-charcoal mt-0.5">{a.vehicleType || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Class</span><p className="text-charcoal mt-0.5">{a.vehicleClass || '—'}</p></div>
                  <div><span className="text-xs text-neutral-500">Location</span><p className="text-charcoal mt-0.5">{a.vehicleLocation || '—'}</p></div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-2 text-xs">
              {/* Billing */}
              <div><span className="text-xs text-neutral-500">Period of Hire</span><p className="text-charcoal mt-0.5">{a.periodOfHire ? `${a.periodOfHire} months` : '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Unit Rate</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.unitRate)}</p></div>
              <div><span className="text-xs text-neutral-500">Rental Amount</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.rentalAmount)}</p></div>
              <div><span className="text-xs text-neutral-500">Deposit</span><p className="text-charcoal mt-0.5">{fmtMoney(a.depositAmount)}</p></div>
              <div><span className="text-xs text-neutral-500">Advance Bill Count</span><p className="text-charcoal mt-0.5">{a.advanceBillCount ?? '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Last Bill Date</span><p className="text-charcoal mt-0.5">{fmtDate(a.lastBillDate)}</p></div>
              <div><span className="text-xs text-neutral-500">Transport Charges</span><p className="text-charcoal mt-0.5">{a.transportCharges || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Liquidated Damage</span><p className="text-charcoal mt-0.5">{fmtMoney(a.liquidatedDamage)}</p></div>
              {/* Details */}
              <div><span className="text-xs text-neutral-500">D/O No</span><p className="text-charcoal mt-0.5">{a.deliveryOrderNo || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Customer P/O No</span><p className="text-charcoal mt-0.5">{a.customerPoNo || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Credit Note</span><p className="text-charcoal mt-0.5">{a.creditNote || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">GST Rate</span><p className="text-charcoal mt-0.5">{a.gstRate != null ? `${a.gstRate}%` : '—'}</p></div>
              {/* Insurance */}
              <div><span className="text-xs text-neutral-500">3rd Party Damage</span><p className="text-charcoal mt-0.5">{fmtMoney(a.thirdPartyDamage)}</p></div>
              <div><span className="text-xs text-neutral-500">3rd Party Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.thirdPartyExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Own Damage Excess</span><p className="text-charcoal mt-0.5 font-semibold">{fmtMoney(a.ownDamageExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Malaysia Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.malaysiaExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Windscreen Excess</span><p className="text-charcoal mt-0.5">{fmtMoney(a.windscreenExcess)}</p></div>
              <div><span className="text-xs text-neutral-500">Airside Insurance</span><p className="text-charcoal mt-0.5">{a.airsideInsurance || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Collision Damage</span><p className="text-charcoal mt-0.5">{a.collisionDamage || '—'}</p></div>
              <div><span className="text-xs text-neutral-500">Personal Accident</span><p className="text-charcoal mt-0.5">{a.personalAccidentInsurance || '—'}</p></div>
              {/* Meta */}
              {normalizeSalesperson(a.salesman) && <div><span className="text-xs text-neutral-500">Salesperson</span><p className="text-charcoal mt-0.5">{displaySalesperson(a.salesman)}</p></div>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
