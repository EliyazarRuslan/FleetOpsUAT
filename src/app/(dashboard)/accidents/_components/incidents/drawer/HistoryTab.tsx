'use client';

import CaseHistory from '@/components/ui/case/CaseHistory';
import { historyEvents } from './caseModel';
import type { IncidentTabProps } from './tabTypes';

/** Every recorded change: status, fields, costs, statements, attachments, NRIC reveals. */
export default function HistoryTab({ detail }: IncidentTabProps) {
  return <CaseHistory events={historyEvents(detail.events)} pageSize={12} />;
}
