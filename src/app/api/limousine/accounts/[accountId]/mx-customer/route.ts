import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { MX_CUSTOMER_RE } from '@/lib/limoInvoice/types';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { MISSING_LIMO_INVOICE_SCHEMA } from '@/server/limoInvoice/schema';
import { findAccountMxCustomer, saveAccountMxCustomer } from '@/server/limoInvoice/store';

type RouteContext = { params: Promise<{ accountId: string }> };

const accountIdSchema = z.string().uuid();

// The Maximo (AX) customer number the account's jobs are invoiced to, typed in
// by hand — e.g. C00000430. An empty value clears it.
const putSchema = z.object({
  mxCustomer: z.string().trim().toUpperCase()
    .refine((v) => v === '' || MX_CUSTOMER_RE.test(v), 'Enter the Maximo customer number, e.g. C00000430 (letters, digits, - _ ~ only)'),
});

/** PUT { mxCustomer } — save (or clear) the account's Maximo customer number. */
export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'mx-customer', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId } = await params;
    if (!accountIdSchema.safeParse(accountId).success) return NextResponse.json({ success: false, error: 'Account not found' }, { status: 404 });
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid customer number' }, { status: 400 });
    const next = parsed.data.mxCustomer || null;

    const pool = await getPool();
    const account = await pool.request().input('id', sql.UniqueIdentifier, accountId)
      .query<{ company_name: string; account_code: string | null }>('SELECT company_name, account_code FROM dbo.Limousine WHERE id = @id');
    const found = account.recordset[0];
    if (!found) return NextResponse.json({ success: false, error: 'Account not found' }, { status: 404 });

    const previous = await findAccountMxCustomer(pool, accountId);
    if (previous !== next) {
      await saveAccountMxCustomer(pool, accountId, next, user.userId);
      logActionAudit(user, {
        action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_account_mx_customers', recordId: accountId,
        fieldName: 'mx_customer', oldValue: previous ?? '', newValue: next ?? '',
        summary: `${next ? `Set Maximo customer number to ${next}` : 'Cleared the Maximo customer number'} on limousine account ${found.account_code || found.company_name}`,
      }).catch((e) => console.error('[limousine account mx-customer PUT] audit failed:', e));
    }
    return NextResponse.json({ success: true, data: { mxCustomer: next } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_LIMO_INVOICE_SCHEMA }, { status: 503 });
    console.error('[limousine account mx-customer PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save the Maximo customer number' }, { status: 500 });
  }
}
