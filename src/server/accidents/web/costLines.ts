// Ownership checks for the staff cost and attachment routes: the row must sit
// on the incident case named in the URL, else NOT_FOUND (no cross-case edits).
import { getReadPool, sql } from '@/lib/db';
import { listAttachments, type AccidentAttachment } from '../attachments';
import { AccidentError } from '../errors';
import { requireAccidentSchema } from '../txn';

export async function assertCostOnCase(caseId: string, costId: string): Promise<void> {
  await requireAccidentSchema();
  const pool = await getReadPool();
  const r = await pool.request()
    .input('id', sql.NVarChar(100), costId)
    .input('case_id', sql.NVarChar(100), caseId)
    .query('SELECT id FROM fc_accident_costs WHERE id = @id AND case_id = @case_id AND deleted_at IS NULL');
  if (r.recordset.length === 0) throw new AccidentError('NOT_FOUND', 'Cost line not found');
}

/** A live attachment of this case (case-level or on one of its statements), or NOT_FOUND. */
export async function caseAttachment(caseId: string, attachmentId: string): Promise<AccidentAttachment> {
  const hit = (await listAttachments(caseId)).find((a) => a.id === attachmentId);
  if (!hit) throw new AccidentError('NOT_FOUND', 'Attachment not found');
  return hit;
}
