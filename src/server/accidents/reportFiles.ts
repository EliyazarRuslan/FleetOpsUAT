// Files that belong to one SAS statement (spec 2026-10-23 §3.3, §3.5, §4):
// the sketch plan (set by its upload route, so autosaves never race the
// file), the generated PDF (stamped once, after signing) and the statement's
// checklist attachments. Callers enforce mobile ownership / staff permission.
import { getPool, getReadPool, sql } from '@/lib/db';
import { uploadUrl } from '@/lib/accidents/sasFields';
import { isAccidentFileIn } from '@/lib/accidents/uploads';
import { SKETCH_MODES } from '@/lib/accidents/sasForm';
import type { AttachmentKind } from '@/lib/accidents/vocabulary';
import { AccidentError } from './errors';
import { decodeRow, lockReport } from './reports';
import { inAccidentTransaction, requireAccidentSchema } from './txn';

type SketchMode = (typeof SKETCH_MODES)[number];

/** Point the draft's sketch at a stored file (the story text stays as typed). */
export async function attachSketch(reportId: string, file: { url: string; mode: SketchMode }): Promise<{ revision: number }> {
  if (!isAccidentFileIn(file.url, reportId) || !SKETCH_MODES.includes(file.mode)) {
    throw new AccidentError('INVALID', 'Invalid sketch file');
  }
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    const row = await lockReport(exec, reportId);
    if (row.status !== 'DRAFT') throw new AccidentError('NOT_DRAFT', 'The statement is signed or void and can no longer change');
    const { form } = decodeRow(row);
    const next = { ...form, sketch: { ...form.sketch, mode: file.mode, url: file.url } };
    await exec()
      .input('id', sql.NVarChar(100), reportId)
      .input('form', sql.NVarChar(sql.MAX), JSON.stringify(next))
      .input('sketch', sql.NVarChar(500), file.url)
      .query(`UPDATE fc_accident_reports SET form_data = @form, sketch_url = @sketch,
        revision = revision + 1, updated_at = GETDATE() WHERE id = @id`);
    return { revision: row.revision + 1 };
  }, 'attachSketch');
}

/** Stamp the generated PDF on a signed statement (first writer wins); returns the stored url. */
export async function setReportPdf(reportId: string, url: string): Promise<string | null> {
  if (!uploadUrl.safeParse(url).success) throw new AccidentError('INVALID', 'Invalid PDF location');
  await requireAccidentSchema();
  const pool = await getPool();
  await pool.request()
    .input('id', sql.NVarChar(100), reportId)
    .input('url', sql.NVarChar(500), url)
    .query(`UPDATE fc_accident_reports SET pdf_url = @url, updated_at = GETDATE()
      WHERE id = @id AND status = 'SIGNED' AND pdf_url IS NULL`);
  const r = await pool.request().input('id', sql.NVarChar(100), reportId)
    .query<{ pdf_url: string | null; status: string }>('SELECT pdf_url, status FROM fc_accident_reports WHERE id = @id');
  return r.recordset[0]?.pdf_url ?? null;
}

export interface ReportAttachment {
  id: string;
  kind: AttachmentKind;
  url: string | null;
  linkUrl: string | null;
  fileName: string | null;
  contentType: string | null;
  createdAt: Date;
}

interface AttachmentRow {
  id: string;
  kind: AttachmentKind;
  url: string | null;
  link_url: string | null;
  file_name: string | null;
  content_type: string | null;
  created_at: Date;
}

const ATTACHMENT_COLUMNS = 'id, report_id, kind, url, link_url, file_name, content_type, sha256, created_at';

const toAttachment = (a: AttachmentRow): ReportAttachment => ({
  id: a.id, kind: a.kind, url: a.url, linkUrl: a.link_url, fileName: a.file_name, contentType: a.content_type, createdAt: a.created_at,
});

export async function listReportAttachments(reportId: string): Promise<ReportAttachment[]> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('rid', sql.NVarChar(100), reportId).query<AttachmentRow>(`
    SELECT ${ATTACHMENT_COLUMNS} FROM fc_accident_attachments
    WHERE report_id = @rid AND deleted_at IS NULL
    ORDER BY created_at, id`);
  return r.recordset.map(toAttachment);
}

/** One live attachment of this statement, or null (never another statement's file). */
export async function getReportAttachment(reportId: string, attachmentId: string): Promise<ReportAttachment | null> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request()
    .input('rid', sql.NVarChar(100), reportId)
    .input('id', sql.NVarChar(100), attachmentId)
    .query<AttachmentRow>(`SELECT ${ATTACHMENT_COLUMNS} FROM fc_accident_attachments
      WHERE id = @id AND report_id = @rid AND deleted_at IS NULL`);
  const row = r.recordset[0];
  return row ? toAttachment(row) : null;
}
