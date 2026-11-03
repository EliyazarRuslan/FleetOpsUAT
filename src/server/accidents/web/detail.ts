// The case drawer's one read (spec 2026-10-23 §5): case fields, statements
// (masked — the mobile DTO shape minus the caller-relative bits), cost lines
// and totals, attachments as handles (bytes only via the access-checked file
// route) and the event timeline. Staff statement reads reuse the M2 DTO.
import type {
  CaseAttachmentDto, CaseEventDto, CostsDto, IncidentDetailDto, StaffStatementDto,
} from '@/lib/accidents/web/types';
import { listAttachments, type AccidentAttachment } from '../attachments';
import { listCosts } from '../costs';
import { listEvents, type AccidentEvent } from '../events';
import { toMobileStatement } from '../mobile/dto';
import { listReportAttachments, type ReportAttachment } from '../reportFiles';
import { getReport, listReports, type ReportView } from '../reports';
import { getIncidentCase } from './caseDetail';

const iso = (d: Date | string): string => new Date(d).toISOString();

export function toStaffStatement(
  view: ReportView, header: { incidentNo: string | null; vehicleNo: string | null }, attachments: readonly ReportAttachment[],
): StaffStatementDto {
  const dto = toMobileStatement(view, header, attachments, '');
  return {
    id: dto.id, caseId: dto.caseId, incidentNo: dto.incidentNo, vehicleNo: dto.vehicleNo, status: dto.status,
    revision: dto.revision, form: dto.form as Record<string, unknown>, signatures: dto.signatures, signedAt: dto.signedAt,
    hasPdf: dto.hasPdf, hasSketch: dto.hasSketch, attachments: dto.attachments, updatedAt: dto.updatedAt,
    voidReason: view.voidReason,
    startedBy: view.createdByUserId != null ? 'OFFICE' : 'MOBILE',
  };
}

/** One statement of this case for staff, or NOT_FOUND-equivalent null when it belongs elsewhere. */
export async function staffStatement(caseId: string, reportId: string, header: { incidentNo: string; vehicleNo: string }): Promise<StaffStatementDto | null> {
  const view = await getReport(reportId);
  if (view.caseId !== caseId) return null;
  return toStaffStatement(view, header, await listReportAttachments(view.id));
}

const toAttachment = (a: AccidentAttachment): CaseAttachmentDto => ({
  id: a.id, reportId: a.reportId, kind: a.kind, fileName: a.fileName, contentType: a.contentType,
  linkUrl: a.linkUrl, hasFile: Boolean(a.url), createdAt: iso(a.createdAt),
});

const toEvent = (e: AccidentEvent): CaseEventDto => ({
  id: e.id, kind: e.kind, from: e.from, to: e.to, note: e.note, actorName: e.actorName, at: iso(e.at),
});

async function costsDto(caseId: string): Promise<CostsDto> {
  const c = await listCosts(caseId);
  return {
    lines: c.lines.map((l) => ({
      id: l.id, costType: l.costType, claimType: l.claimType, payer: l.payer, amount: l.amount,
      invoiceNo: l.invoiceNo, note: l.note, createdAt: iso(l.createdAt),
    })),
    totals: c.totals,
    legacy: c.legacy,
  };
}

export async function incidentDetail(caseId: string): Promise<IncidentDetailDto> {
  const kase = await getIncidentCase(caseId);
  const header = { incidentNo: kase.incidentNo, vehicleNo: kase.vehicleNo };
  const [reports, costs, attachments, events] = await Promise.all([
    listReports(caseId), costsDto(caseId), listAttachments(caseId), listEvents(caseId),
  ]);
  const statements = reports.map((view) => toStaffStatement(
    view, header, attachments.filter((a) => a.reportId === view.id),
  ));
  return { case: kase, statements, costs, attachments: attachments.map(toAttachment), events: events.map(toEvent) };
}
