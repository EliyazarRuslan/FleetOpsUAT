'use client';

import { ApprovalFooter } from '../detail-primitives';
import TimelineSection from './TimelineSection';
import {
  ClaimIdentityGrid,
  OvertimeSection,
  PhotosSection,
  ReplacementSection,
  TripSection,
  VehicleExpenseSection,
} from './ClaimDetailSections';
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
  const vehicleLabel = claim.job.vehicleNumber ?? 'Unknown vehicle';

  return (
    <div className="space-y-5">
      <ClaimIdentityGrid claim={claim} />

      {claim.timeline && <TimelineSection t={claim.timeline} />}

      <TripSection claim={claim} />
      <OvertimeSection claim={claim} />
      <VehicleExpenseSection claim={claim} vehicle={claim.job.vehicleNumber} />

      {claim.job.replacementVehicle && (
        <ReplacementSection claim={claim} vehicle={claim.job.replacementVehicle} />
      )}

      <PhotosSection photos={claim.photos} />

      <ApprovalFooter
        status={claim.approvalStatus}
        rejectionReason={claim.rejectionReason}
        working={working}
        canDo={canDo}
        rejectAction="ccr-reject"
        approveAction="ccr-approve"
        rejectAriaLabel={`Reject claim #${claim.id} · ${vehicleLabel}`}
        approveAriaLabel={`Approve claim #${claim.id} · ${vehicleLabel}`}
        onApprove={onApprove}
        onReject={onReject}
      />
    </div>
  );
}
