// SAS page-2 checklist attachments (spec 2026-10-23 §3.5): photos, IC/DL,
// company stamp, insurance cert, police report, video link, other. Files must
// already be stored under /uploads/ (the photo pipeline lands in M2); a
// signed statement's attachments are locked with it. Removal is soft.
import { getReadPool, sql } from '@/lib/db';
import { attachmentInputSchema, type AttachmentInput } from '@/lib/accidents/schemas';
import type { AttachmentKind } from '@/lib/accidents/vocabulary';
import { AccidentError } from './errors';
import { recordEvent } from './events';
import { inAccidentTransaction, newId, requireAccidentSchema, type Actor, type Exec } from './txn';

async function assertCase(exec: Exec, caseId: string): Promise<void> {
  const r = await exec().input('id', sql.NVarChar(100), caseId).query('SELECT id FROM fc_accident_cases WITH (UPDLOCK) WHERE id = @id');
  if (r.recordset.length === 0) throw new AccidentError('NOT_FOUND', 'Accident case not found');
}

async function assertDraftReport(exec: Exec, caseId: string, reportId: string): Promise<void> {
  const r = await exec()
    .input('rid', sql.NVarChar(100), reportId)
    .input('cid', sql.NVarChar(100), caseId)
    .query<{ status: string }>('SELECT status FROM fc_accident_reports WITH (UPDLOCK) WHERE id = @rid AND case_id = @cid');
  const status = r.recordset[0]?.status;
  if (!status) throw new AccidentError('INVALID', 'That statement is not on this case');
  if (status !== 'DRAFT') throw new AccidentError('NOT_DRAFT', 'The statement is signed or void — attachments are locked');
}

export async function addAttachment(caseId: string, input: AttachmentInput, actor: Actor): Promise<{ id: string }> {
  const parsed = attachmentInputSchema.safeParse(input);
  if (!parsed.success) throw new AccidentError('INVALID', parsed.error.issues[0]?.message ?? 'Invalid attachment');
  const a = parsed.data;
  await requireAccidentSchema();
  return inAccidentTransaction(async (exec) => {
    await assertCase(exec, caseId);
    if (a.reportId) await assertDraftReport(exec, caseId, a.reportId);
    const id = newId();
    await exec()
      .input('id', sql.NVarChar(100), id)
      .input('case_id', sql.NVarChar(100), caseId)
      .input('report_id', sql.NVarChar(100), a.reportId || null)
      .input('kind', sql.VarChar(20), a.kind)
      .input('url', sql.NVarChar(500), a.url ?? null)
      .input('link_url', sql.NVarChar(500), a.linkUrl ?? null)
      .input('file_name', sql.NVarChar(255), a.fileName || null)
      .input('content_type', sql.NVarChar(100), a.contentType || null)
      .input('sha256', sql.Char(64), a.sha256?.toLowerCase() ?? null)
      .input('user', sql.Int, actor.userId ?? null)
      .input('mobile', sql.NVarChar(100), actor.mobileUserId ?? null)
      .query(`
        INSERT INTO fc_accident_attachments
          (id, case_id, report_id, kind, url, link_url, file_name, content_type, sha256, uploaded_by_user_id, uploaded_by_mobile_user_id)
        VALUES (@id, @case_id, @report_id, @kind, @url, @link_url, @file_name, @content_type, @sha256, @user, @mobile)`);
    await recordEvent(exec, caseId, { kind: 'ATTACHMENT', from: null, to: a.kind, note: a.fileName || null }, actor);
    return { id };
  }, 'addAttachment');
}

export async function removeAttachment(attachmentId: string, actor: Actor): Promise<void> {
  await requireAccidentSchema();
  await inAccidentTransaction(async (exec) => {
    const r = await exec().input('id', sql.NVarChar(100), attachmentId).query<{ case_id: string; kind: AttachmentKind; report_status: string | null }>(`
      SELECT a.case_id, a.kind, r.status AS report_status
      FROM fc_accident_attachments a WITH (UPDLOCK)
      LEFT JOIN fc_accident_reports r ON r.id = a.report_id
      WHERE a.id = @id AND a.deleted_at IS NULL`);
    const row = r.recordset[0];
    if (!row) throw new AccidentError('NOT_FOUND', 'Attachment not found');
    if (row.report_status !== null && row.report_status !== 'DRAFT') {
      throw new AccidentError('NOT_DRAFT', 'Attachments of a signed or void statement cannot be removed');
    }
    await exec().input('id', sql.NVarChar(100), attachmentId).query('UPDATE fc_accident_attachments SET deleted_at = GETDATE() WHERE id = @id');
    await recordEvent(exec, row.case_id, { kind: 'ATTACHMENT', from: row.kind, to: null, note: 'Removed' }, actor);
  }, 'removeAttachment');
}

export interface AccidentAttachment {
  id: string;
  reportId: string | null;
  kind: AttachmentKind;
  url: string | null;
  linkUrl: string | null;
  fileName: string | null;
  contentType: string | null;
  sha256: string | null;
  createdAt: Date;
}

interface AttachmentRow {
  id: string;
  report_id: string | null;
  kind: AttachmentKind;
  url: string | null;
  link_url: string | null;
  file_name: string | null;
  content_type: string | null;
  sha256: string | null;
  created_at: Date;
}

export async function listAttachments(caseId: string): Promise<AccidentAttachment[]> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request().input('case_id', sql.NVarChar(100), caseId).query<AttachmentRow>(`
    SELECT id, report_id, kind, url, link_url, file_name, content_type, sha256, created_at
    FROM fc_accident_attachments
    WHERE case_id = @case_id AND deleted_at IS NULL
    ORDER BY kind, created_at`);
  return r.recordset.map((a) => ({
    id: a.id, reportId: a.report_id, kind: a.kind, url: a.url, linkUrl: a.link_url, fileName: a.file_name,
    contentType: a.content_type, sha256: a.sha256, createdAt: a.created_at,
  }));
}
