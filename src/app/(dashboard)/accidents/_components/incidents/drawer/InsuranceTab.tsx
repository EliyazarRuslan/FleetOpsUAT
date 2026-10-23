'use client';

import IncidentFieldsSection from './IncidentFieldsSection';
import type { IncidentTabProps } from './tabTypes';

const INSURANCE_KEYS = ['insurer', 'policyNo', 'coverage', 'claiming', 'claimStatus', 'claimOutcome', 'disputeReason'] as const;

/** Insurance & claim: insurer, policy, coverage, who is claimed, claim state and outcome. */
export default function InsuranceTab({ detail, canDo, refresh }: IncidentTabProps) {
  return <IncidentFieldsSection title="Insurance & claim" kase={detail.case} keys={INSURANCE_KEYS} canEdit={canDo('set-status')} refresh={refresh} />;
}
