'use client';

import CaseHistory from '@/components/ui/case/CaseHistory';
import { TIMELINE_KEYS } from '@/lib/accidents/casePatch';
import { fmtSgDateTime } from '@/lib/sgTime';
import { historyEvents } from './caseModel';
import IncidentFieldsSection from './IncidentFieldsSection';
import type { IncidentTabProps } from './tabTypes';

/** Timeline: the typed milestone dates (editable) and the status changes that drove the case. */
export default function TimelineTab({ detail, canDo, refresh }: IncidentTabProps) {
  const c = detail.case;
  const cleared = c.timeline.clearedAt ? [{ key: 'clearedAt', label: 'Repaired & cleared', value: fmtSgDateTime(c.timeline.clearedAt) }] : [];
  const statusEvents = historyEvents(detail.events.filter((e) => e.kind === 'STATUS'));
  return (
    <div className="space-y-6">
      <IncidentFieldsSection title="Key dates" kase={c} keys={TIMELINE_KEYS} canEdit={canDo('set-status')} refresh={refresh} extra={cleared} />
      <CaseHistory title="Status changes" events={statusEvents} emptyText="No status changes yet." />
    </div>
  );
}
