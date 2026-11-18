import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { logActionAudit } from '@/server/audit';
import { masterRateDocumentsFail } from '@/server/limousineAccountMasterRateDocuments';

type RouteContext = { params: Promise<{ accountId: string; periodId: string; documentId: string }> };
const idSchema = z.string().uuid();

/** DELETE …/master-rates/[periodId]/documents/[documentId] — detach a file.
 *  The stored bytes are kept (audit trail); only the attachment row goes. */
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId, periodId, documentId } = await params;
    if (![accountId, periodId, documentId].every((id) => idSchema.safeParse(id).success)) {
      return NextResponse.json({ success: false, error: 'Invalid account, period or document id' }, { status: 400 });
    }
    const pool = await getPool();
    const deleted = await pool.request()
      .input('account_id', sql.UniqueIdentifier, accountId)
      .input('period_id', sql.UniqueIdentifier, periodId)
      .input('document_id', sql.UniqueIdentifier, documentId)
      .query<{ original_name: string }>(`
        DELETE d
        OUTPUT DELETED.original_name
        FROM dbo.fc_limousine_account_master_rate_documents d
        JOIN dbo.fc_limousine_account_master_rates p ON p.id = d.period_id
        WHERE d.id = @document_id AND d.period_id = @period_id AND p.account_id = @account_id
      `);
    const removed = deleted.recordset[0];
    if (!removed) return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404 });
    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_limousine_account_master_rate_documents', recordId: documentId,
      summary: `Removed ${removed.original_name} from Master contract period ${periodId} (account ${accountId})`,
    }).catch((error) => console.error('[limousine account master rate documents DELETE] audit failed:', error));
    return NextResponse.json({ success: true });
  } catch (error) {
    return masterRateDocumentsFail(error, 'remove');
  }
}
