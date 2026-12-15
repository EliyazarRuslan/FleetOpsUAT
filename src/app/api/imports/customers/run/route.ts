/**
 * POST /api/imports/customers/run
 *
 * Rebuilds fc_customers from ACTIVE GBCR agreements, read from the Maximo
 * database itself (MAXIMO_DB_*).
 * super_admin only. Safe to re-run (upsert by customer_code).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { runCustomersImport } from '@/server/imports/customersImport';

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }
  if (user.role !== 'super_admin') {
    return NextResponse.json({ success: false, error: 'Only super_admin may run customer imports' }, { status: 403 });
  }

  const result = await runCustomersImport();

  if (result.status === 'ERROR') {
    return NextResponse.json({ success: false, error: result.errors[0] ?? 'Import failed', data: result }, { status: 500 });
  }
  return NextResponse.json({ success: true, data: result });
}
