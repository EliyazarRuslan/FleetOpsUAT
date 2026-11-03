// What a mobile client may see of a statement: masked form, signature roles
// and times (never the image urls), whether a PDF exists, and attachment
// handles (served through the access-checked file route, never a bare url).
import type { ReportStatus } from '@/lib/accidents/vocabulary';
import type { MaskedForm } from '../reportCodec';
import type { ReportAttachment } from '../reportFiles';
import type { ReportView } from '../reports';
import type { CaseHeader } from './reads';

export interface MobileAttachmentDto {
  id: string;
  kind: ReportAttachment['kind'];
  fileName: string | null;
  contentType: string | null;
  linkUrl: string | null;
  createdAt: string;
}

export interface MobileStatementDto {
  id: string;
  caseId: string;
  incidentNo: string | null;
  vehicleNo: string | null;
  status: ReportStatus;
  revision: number;
  form: MaskedForm;
  signatures: Array<{ role: string; name: string | null; signedAt: string }>;
  signedAt: string | null;
  hasPdf: boolean;
  hasSketch: boolean;
  attachments: MobileAttachmentDto[];
  /** The caller started it (only the creator may void a draft). */
  mine: boolean;
  updatedAt: string;
}

const iso = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

/** The sketch file is fetched by handle like any attachment; its stored url stays server-side. */
function withoutSketchUrl(form: MaskedForm): MaskedForm {
  if (!form.sketch) return form;
  const sketch = { ...form.sketch };
  delete sketch.url;
  return { ...form, sketch };
}

export function toMobileStatement(
  view: ReportView, header: CaseHeader, attachments: readonly ReportAttachment[], mobileUserId: string,
): MobileStatementDto {
  return {
    id: view.id,
    caseId: view.caseId,
    incidentNo: header.incidentNo,
    vehicleNo: header.vehicleNo,
    status: view.status,
    revision: view.revision,
    form: withoutSketchUrl(view.form),
    signatures: (view.signatures?.entries ?? []).map((e) => ({ role: e.role, name: e.name ?? null, signedAt: e.signedAt })),
    signedAt: iso(view.signedAt),
    hasPdf: Boolean(view.pdfUrl),
    hasSketch: Boolean(view.form.sketch?.url),
    attachments: attachments.map((a) => ({
      id: a.id, kind: a.kind, fileName: a.fileName, contentType: a.contentType, linkUrl: a.linkUrl, createdAt: new Date(a.createdAt).toISOString(),
    })),
    mine: view.createdByMobileUserId === mobileUserId,
    updatedAt: new Date(view.updatedAt).toISOString(),
  };
}
