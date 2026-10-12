import type { CaseHistoryEvent } from '@/components/ui/case/historyEvents';
import type { BreakdownCase } from './types';

/**
 * Case-level milestones the breakdowns list already carries (report, mobile
 * report, close). The source job's journey is merged in by the drawer.
 */
export function recoveryCaseEvents(c: BreakdownCase): CaseHistoryEvent[] {
  const events: CaseHistoryEvent[] = [
    { id: `case:${c.id}:reported`, at: c.reportedAt, title: 'Case reported', detail: c.summary || null, actor: c.reportedByUser?.fullName ?? null, tone: 'neutral' },
  ];
  if (c.mobileReport?.submittedAt) {
    events.push({
      id: `case:${c.id}:mobile-report`,
      at: c.mobileReport.submittedAt,
      title: 'Mobile report submitted',
      detail: c.mobileReport.jobType || null,
      actor: c.mobileReport.callerName || null,
      tone: 'info',
    });
  }
  if (c.resolvedAt) {
    events.push({ id: `case:${c.id}:resolved`, at: c.resolvedAt, title: 'Case closed', tone: 'success' });
  }
  return events;
}

/**
 * Source job fields the drawer's Job section edits, keyed by the detailing
 * PATCH field names (customerName is `username` there). Same fields the
 * board's job panel already edits — no new edit surface.
 */
export function sourceJobEditValues(c: BreakdownCase): Record<string, string> {
  const j = c.sourceJob;
  if (!j) return {};
  return {
    jobPic: j.jobPic ?? '',
    username: j.customerName ?? '',
    contactNumber: j.contactNumber ?? '',
    company: j.company ?? '',
    address: j.address ?? '',
    remarks: j.remarks ?? '',
  };
}
