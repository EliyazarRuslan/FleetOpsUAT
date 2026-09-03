'use client';

import { ApprovalFooter, Info, Section } from '../detail-primitives';
import { formatDateTime, hasWorkshopInfo, type BreakdownClaimDetail } from './types';

/* ------------------------------------------------------------------ *
 * SRT breakdown submission detail — identity grid, incident/caller/
 * customer-service sections, optional workshop + case context, footer.
 * ------------------------------------------------------------------ */

export default function BreakdownClaimDetailView({
  claim,
  working,
  canDo = () => true,
  onApprove,
  onReject,
}: {
  claim: BreakdownClaimDetail;
  working: boolean;
  /** Action permission check — defaults to allow-all when not provided. */
  canDo?: (action: string) => boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <div className="space-y-5">
      <IdentityGrid claim={claim} />
      <IncidentSection claim={claim} />
      <CallerSection claim={claim} />

      <Section title="Customer services">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Info
            label="Needs replacement"
            value={claim.needsReplacement ? 'YES' : 'NO'}
          />
        </div>
      </Section>

      {hasWorkshopInfo(claim) && <WorkshopSection claim={claim} />}

      {claim.breakdownCase && <BreakdownCaseSection kase={claim.breakdownCase} />}

      <ApprovalFooter
        status={claim.approvalStatus}
        rejectionReason={claim.rejectionReason}
        working={working}
        canDo={canDo}
        rejectAction="srt-reject"
        approveAction="srt-approve"
        rejectAriaLabel={`Reject breakdown submission #${claim.id}`}
        approveAriaLabel={`Approve breakdown submission #${claim.id}`}
        onApprove={onApprove}
        onReject={onReject}
      />
    </div>
  );
}

function IdentityGrid({ claim }: { claim: BreakdownClaimDetail }) {
  return (
    <div className="grid grid-cols-2 gap-3 text-sm">
      <Info
        label="Vehicle"
        value={`${claim.vehicleNumber ?? '—'} · ${claim.vehicleModel ?? '—'}`}
      />
      <Info label="Company" value={claim.company ?? '—'} />
      <Info label="Job ref" value={claim.jobRef ?? '—'} />
      <Info label="Incident type" value={claim.incidentType ?? '—'} />
      <Info label="SRT" value={claim.runnerName ?? '—'} />
      <Info label="SRT phone" value={claim.runnerPhone ?? '—'} />
    </div>
  );
}

function IncidentSection({ claim }: { claim: BreakdownClaimDetail }) {
  return (
    <Section title="Incident">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Activation date" value={claim.activationDate ?? '—'} />
        <Info label="Activation time" value={claim.activationTime ?? '—'} />
        <Info label="Call taken by" value={claim.callTakenBy ?? '—'} />
        <Info label="Location" value={claim.location ?? '—'} span={2} />
        <Info
          label="Breakdown details"
          value={claim.breakdownDetails ?? '—'}
          span={2}
        />
        <Info label="Remarks" value={claim.remarks ?? '—'} span={2} />
      </div>
    </Section>
  );
}

function CallerSection({ claim }: { claim: BreakdownClaimDetail }) {
  return (
    <Section title="Caller">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Caller name" value={claim.callerName ?? '—'} />
        <Info label="Caller HP" value={claim.callerHp ?? '—'} />
      </div>
    </Section>
  );
}

function WorkshopSection({ claim }: { claim: BreakdownClaimDetail }) {
  return (
    <Section title="Workshop information">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Workshop" value={claim.workshop ?? '—'} />
        <Info label="Accident to" value={claim.accidentTo ?? '—'} />
        <Info label="Towing vendor" value={claim.towingVendor ?? '—'} />
        <Info label="Tow phone" value={claim.towPhone ?? '—'} />
      </div>
    </Section>
  );
}

function BreakdownCaseSection({ kase }: { kase: NonNullable<BreakdownClaimDetail['breakdownCase']> }) {
  return (
    <Section title="Breakdown case">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <Info label="Severity" value={kase.severity ?? '—'} />
        <Info label="Urgency" value={kase.urgency ?? '—'} />
        <Info label="Tow required" value={kase.towRequired ? 'YES' : 'NO'} />
        <Info label="Customer" value={kase.customerName ?? '—'} />
        <Info label="Reported" value={formatDateTime(kase.reportedAt)} />
        <Info label="Resolved" value={formatDateTime(kase.resolvedAt)} />
        <Info label="Summary" value={kase.summary ?? '—'} span={2} />
      </div>
    </Section>
  );
}
