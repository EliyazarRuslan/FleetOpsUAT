// Assemble the mobile statement DTO (case header + this statement's attachments).
import { listReportAttachments } from '../reportFiles';
import type { ReportView } from '../reports';
import { toMobileStatement, type MobileStatementDto } from './dto';
import { caseHeader } from './reads';

export async function loadStatementDto(view: ReportView, mobileUserId: string): Promise<MobileStatementDto> {
  const [header, attachments] = await Promise.all([caseHeader(view.caseId), listReportAttachments(view.id)]);
  return toMobileStatement(view, header, attachments, mobileUserId);
}
