'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  CATEGORY_TONE,
  humanizeCategory,
  type CustomerClaimDto,
} from './claimTypes';

/* ------------------------------------------------------------------ *
 * Claim details — status/category badges, the field grid, description
 * ------------------------------------------------------------------ */

export default function ClaimDetails({ claim }: { claim: CustomerClaimDto }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={claim.status} />
        <StatusBadge tone={CATEGORY_TONE[claim.category]} size="sm">
          {humanizeCategory(claim.category)}
        </StatusBadge>
      </div>

      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Amount" value={formatCurrency(Number(claim.amount))} mono />
        <Info label="Submitted" value={formatDate(claim.createdAt)} />
        <Info label="Claimant" value={claim.claimantName ?? '—'} />
        <Info label="Claimant email" value={claim.claimantEmail ?? '—'} />
        <Info label="Vehicle" value={claim.vehicleId ?? '—'} mono />
        <Info label="Job" value={claim.jobId ?? '—'} mono />
        <Info label="Customer code" value={claim.customerCode ?? '—'} mono />
        <Info label="Customer name" value={claim.customerName ?? '—'} />
      </div>

      {claim.description && (
        <div>
          <div className="label-section text-neutral-500">Description</div>
          <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-700">{claim.description}</p>
        </div>
      )}
    </>
  );
}

function Info({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-xs font-medium text-neutral-500">
        {label}
      </div>
      <div className={`text-sm text-neutral-700 ${mono ? 'tabular-nums' : ''}`}>{value}</div>
    </div>
  );
}
