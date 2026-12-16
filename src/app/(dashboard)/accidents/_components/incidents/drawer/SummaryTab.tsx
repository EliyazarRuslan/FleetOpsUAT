'use client';

import { fmtDateTime } from '@/lib/format/date';
import { sectionLabel } from '@/components/accidents/accidentLabels';
import IncidentFieldsSection from './IncidentFieldsSection';
import StatusPipeline from './StatusPipeline';
import type { IncidentTabProps } from './tabTypes';

const SUMMARY_KEYS = ['severity', 'driverName', 'rentalAgreementNo', 'description'] as const;

/** Summary: status pipeline, severity and the case's links (driver, agreement, customer). */
export default function SummaryTab({ detail, caseId, canDo, refresh }: IncidentTabProps) {
  const c = detail.case;
  const extra = [
    { key: 'customer', label: 'Customer', value: c.customer ?? '' },
    { key: 'mxAccidentNo', label: 'MX accident no.', value: c.mxAccidentNo ?? '' },
    { key: 'section', label: 'Register group', value: c.section ? sectionLabel(c.section) : '' },
    { key: 'daysDown', label: 'Days down', value: c.daysDown == null ? '' : String(c.daysDown) },
    { key: 'createdAt', label: 'Opened', value: fmtDateTime(c.createdAt) },
  ];
  return (
    <div className="space-y-6">
      <StatusPipeline caseId={caseId} status={c.status} canMove={canDo('set-status')} refresh={refresh} />
      <IncidentFieldsSection title="Case" kase={c} keys={SUMMARY_KEYS} canEdit={canDo('edit-case')} refresh={refresh} extra={extra} />
    </div>
  );
}
