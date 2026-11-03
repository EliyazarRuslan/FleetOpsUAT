// Staff access to one statement: it must belong to the incident case in the
// URL (anything else reads as 404, so ids from another case leak nothing).
import { AccidentError } from '../errors';
import { getReport, type ReportView } from '../reports';
import { incidentHeader } from './caseDetail';
import { assertServerId } from './http';

export interface CaseStatement {
  header: { incidentNo: string; vehicleNo: string };
  view: ReportView;
}

export async function loadCaseStatement(caseId: string, reportId: string): Promise<CaseStatement> {
  assertServerId(caseId, reportId);
  const [header, view] = await Promise.all([incidentHeader(caseId), getReport(reportId)]);
  if (view.caseId !== caseId) throw new AccidentError('NOT_FOUND', 'Accident statement not found');
  return { header, view };
}

export function requireDraft(view: ReportView): void {
  if (view.status !== 'DRAFT') throw new AccidentError('NOT_DRAFT', 'The statement is signed or void and can no longer change');
}
