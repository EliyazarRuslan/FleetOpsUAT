'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import { formatCurrency } from '@/lib/utils';
import { formatJobDate } from './helpers';
import TimelineSection from './TimelineSection';
import type { ClaimDetail } from './types';

export default function ClaimDetailView({
  claim,
  working,
  canDo = () => true,
  onApprove,
  onReject,
}: {
  claim: ClaimDetail;
  working: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="space-y-5">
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

      {claim.timeline && <TimelineSection t={claim.timeline} />}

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

      <Section title="Vehicle expense">
        {claim.vehExpenseDeclared ? (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="Amount" value={claim.vehExpenseAmount != null ? formatCurrency(claim.vehExpenseAmount) : '—'} />
            <Info label="Remarks" value={claim.vehExpenseRemarks ?? '—'} span={2} />
          </div>
        ) : (
          <p className="text-sm text-neutral-400">No expense declared.</p>
        )}
      </Section>

      {claim.job.replacementVehicle && (
        <Section title={`Replacement · ${claim.job.replacementVehicle}`}>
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
      )}

      <Section title={`Photos (${claim.photos.length})`}>
        <div className="grid grid-cols-2 gap-3">
          {claim.photos.map((p) => (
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
              <p className="mt-1 text-[11px] uppercase tracking-section text-neutral-500">{p.kind.replace(/_/g, ' ')}</p>
            </a>
          ))}
        </div>
      </Section>

      {claim.approvalStatus === 'PENDING' ? (
        <div className="flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <Button
            variant="outline"
            onClick={onReject}
            disabled={working || !canDo('ccr-reject')}
            title={canDo('ccr-reject') ? undefined : 'Not permitted for your role'}
            aria-label={`Reject claim #${claim.id} · ${claim.job.vehicleNumber ?? 'Unknown vehicle'}`}
          >
            Reject
          </Button>
          <Button
            variant="accent"
            onClick={onApprove}
            loading={working}
            disabled={working || !canDo('ccr-approve')}
            title={canDo('ccr-approve') ? undefined : 'Not permitted for your role'}
            aria-label={`Approve claim #${claim.id} · ${claim.job.vehicleNumber ?? 'Unknown vehicle'}`}
          >
            Approve
          </Button>
        </div>
      ) : (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm">
          <StatusBadge status={claim.approvalStatus} />
          {claim.rejectionReason && (
            <p className="mt-2 text-xs text-red-700">
              <span className="font-semibold">Reason:</span> {claim.rejectionReason}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-100 bg-white p-4">
      <h4 className="label-section">{title}</h4>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Info({ label, value, span }: { label: string; value: string; span?: number }) {
  return (
    <div className={span === 2 ? 'col-span-2' : ''}>
      <div className="text-[10px] font-semibold uppercase tracking-section text-neutral-400">{label}</div>
      <div className="text-sm text-neutral-700">{value}</div>
    </div>
  );
}
