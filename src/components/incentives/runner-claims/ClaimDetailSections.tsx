'use client';

import { formatCurrency } from '@/lib/utils';
import { Info, Section } from '../detail-primitives';
import { formatJobDate } from './helpers';
import type { ClaimDetail } from './types';

/* ------------------------------------------------------------------ *
 * Render sections for the CCR claim detail modal. Each takes the claim
 * and owns its own null-fallbacks so the parent stays a flat composition.
 * ------------------------------------------------------------------ */

export function ClaimIdentityGrid({ claim }: { claim: ClaimDetail }) {
  return (
    <div className="grid grid-cols-2 gap-3 text-sm">
      <Info label="Vehicle" value={`${claim.job.vehicleNumber ?? '—'} · ${claim.job.vehicleModel ?? '—'}`} />
      <Info label="Company" value={claim.job.company ?? '—'} />
      <Info label="Date" value={formatJobDate(claim.job.jobDate)} />
      <Info label="Detail No." value={claim.job.detailId ?? '—'} />
      <Info label="CCR" value={claim.job.runnerName ?? '—'} />
      <Info label="CCR phone" value={claim.job.runnerPhone ?? '—'} />
      <Info label="CCR email" value={claim.ccrEmail ?? '—'} />
      <Info label="Job PIC" value={claim.job.jobPic ?? '—'} />
    </div>
  );
}

export function TripSection({ claim }: { claim: ClaimDetail }) {
  return (
    <Section title="Trip">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Start time" value={claim.startTime ?? '—'} />
        <Info label="End time" value={claim.endTime ?? '—'} />
        <Info label="No. of details" value={String(claim.numDetails ?? 0)} />
        <Info
          label="Major claim"
          value={claim.majorClaimTier ? `${claim.majorClaimTier} · $${claim.majorClaimAmount?.toFixed(2)}` : '—'}
        />
        <Info label="OBU" value={claim.obuNumber ?? '—'} />
        <Info label="Mileage" value={claim.mileage != null ? String(claim.mileage) : '—'} />
      </div>
      <div className="mt-3 rounded-xl border border-[var(--color-primary)]/30 bg-[var(--color-primary-50)] px-4 py-3">
        <div className="flex items-center justify-between">
          <span className="label-section text-[var(--color-neutral-700)]">Trip allowance</span>
          <span className="font-mono text-lg font-extrabold">${claim.tripAllowanceTotal?.toFixed(2) ?? '0.00'}</span>
        </div>
      </div>
    </Section>
  );
}

export function OvertimeSection({ claim }: { claim: ClaimDetail }) {
  return (
    <Section title="Overtime">
      {claim.overtimeHours != null || claim.overtimeReason ? (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info
            label="Hours"
            value={claim.overtimeHours != null ? claim.overtimeHours.toFixed(1) : '—'}
          />
          <Info
            label="Window"
            value={
              claim.overtimeStart && claim.overtimeEnd
                ? `${claim.overtimeStart} – ${claim.overtimeEnd}`
                : '—'
            }
          />
          <Info label="Reason" value={claim.overtimeReason ?? '—'} span={2} />
        </div>
      ) : (
        <p className="text-sm text-neutral-400">No overtime claimed.</p>
      )}
    </Section>
  );
}

/** Rendered with the user vehicle's plate so finance bills the right one. */
export function VehicleExpenseSection({ claim, vehicle }: { claim: ClaimDetail; vehicle?: string | null }) {
  return (
    <Section title={`Vehicle expense${vehicle ? ` · ${vehicle}` : ''}`}>
      {claim.vehExpenseDeclared ? (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info label="Amount" value={claim.vehExpenseAmount != null ? formatCurrency(claim.vehExpenseAmount) : '—'} />
          <Info label="Remarks" value={claim.vehExpenseRemarks ?? '—'} span={2} />
        </div>
      ) : (
        <p className="text-sm text-neutral-400">No expense declared.</p>
      )}
    </Section>
  );
}

/** Rendered only when the job carries a replacement vehicle. */
export function ReplacementSection({ claim, vehicle }: { claim: ClaimDetail; vehicle: string }) {
  return (
    <Section title={`Replacement · ${vehicle}`}>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Location" value={claim.rplVehLocationFinal ?? '—'} />
        <Info label="Cleanliness" value={claim.rplCleanliness ?? '—'} />
      </div>
      {claim.rplExpenseDeclared && (
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <Info label="Expense" value={claim.rplExpenseAmount != null ? formatCurrency(claim.rplExpenseAmount) : '—'} />
          <Info label="Remarks" value={claim.rplExpenseRemarks ?? '—'} span={2} />
        </div>
      )}
    </Section>
  );
}

export function PhotosSection({ photos }: { photos: ClaimDetail['photos'] }) {
  return (
    <Section title={`Photos (${photos.length})`}>
      <div className="grid grid-cols-2 gap-3">
        {photos.map((p) => (
          <a
            key={p.id}
            href={`/api/runner/submission-photos/${p.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="block"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo served by authenticated API route; cannot use next/image optimization */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo; no static dimensions, next/image not applicable */}
            <img
              src={`/api/runner/submission-photos/${p.id}`}
              alt={p.kind}
              className="aspect-square w-full rounded-lg border border-neutral-200 object-cover"
            />
            <p className="mt-1 text-2xs uppercase tracking-section text-neutral-500">{p.kind.replace(/_/g, ' ')}</p>
          </a>
        ))}
      </div>
    </Section>
  );
}
