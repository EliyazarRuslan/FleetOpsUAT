'use client';

import Link from 'next/link';
import IncidentFieldsSection from './IncidentFieldsSection';
import type { IncidentTabProps } from './tabTypes';

const REPAIR_KEYS = ['workshop', 'estReadyDate', 'dateInWs', 'dateReturn', 'workshopJobId'] as const;

/** Repair: workshop, the linked workshop job, est. ready, date in / out and days in workshop. */
export default function RepairTab({ detail, canDo, refresh }: IncidentTabProps) {
  const r = detail.case.repair;
  const extra = [
    { key: 'daysInWs', label: 'Days in workshop', value: r.daysInWs == null ? '' : String(r.daysInWs) },
    ...(r.workshopJobId ? [{
      key: 'jobLink', label: 'Workshop board',
      value: <Link href={`/workshop?q=${encodeURIComponent(detail.case.vehicleNo)}`} className="interactive rounded font-semibold text-charcoal underline underline-offset-2">Open on the workshop board</Link>,
    }] : []),
  ];
  return (
    <IncidentFieldsSection title="Repair" kase={detail.case} keys={REPAIR_KEYS} canEdit={canDo('edit-case')} refresh={refresh} extra={extra}>
      <p className="text-xs text-neutral-600">
        Completing the linked accident-repair job on the workshop board moves this case to quality check; close it here with “Repaired & cleared”.
      </p>
    </IncidentFieldsSection>
  );
}
