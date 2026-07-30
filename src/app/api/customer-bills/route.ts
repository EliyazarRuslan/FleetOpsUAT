import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';
import {
  listBills,
  createBill,
  getBillById,
  type BillStatus,
  type ListBillsFilters,
  type NewBillLine,
} from '@/server/customerBills';

const BILL_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'finance',
];

const BILL_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'APPROVED',
  'BILLED',
  'PAID',
  'REJECTED',
  'CANCELLED',
] as const;

const SOURCE_KINDS = ['CLAIM', 'CHARGE', 'ADHOC'] as const;

const lineSchema = z.object({
  sourceKind: z.enum(SOURCE_KINDS),
  claimId: z.string().max(100).optional(),
  chargeId: z.string().max(100).optional(),
  description: z.string().min(1).max(1000),
  quantity: z.number().nonnegative(),
  unitPrice: z.number().nonnegative(),
});

const createSchema = z.object({
  customerCode: z.string().min(1).max(50),
  customerName: z.string().min(1).max(255),
  lines: z.array(lineSchema).min(1),
  notes: z.string().max(4000).optional(),
});

/** GET /api/customer-bills — list bills filtered by status/customer/date range. */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'customer-bills', { legacyRoles: BILL_ROLES });

    const url = new URL(request.url);
    const statusParam = url.searchParams.get('status');
    const customerCode = url.searchParams.get('customerCode');
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');

    const filters: ListBillsFilters = {};
    if (statusParam && (BILL_STATUSES as readonly string[]).includes(statusParam)) {
      filters.status = statusParam as BillStatus;
    }
    if (customerCode) filters.customerCode = customerCode;
    if (from) filters.from = from;
    if (to) filters.to = to;

    const bills = await listBills(filters);
    return NextResponse.json({ success: true, data: bills });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load customer bills' }, { status: 500 });
  }
}

/** POST /api/customer-bills — create a DRAFT bill with its lines. */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'customer-bills', { legacyRoles: BILL_ROLES });

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const data = parsed.data;

    const lines: NewBillLine[] = data.lines.map((line) => ({
      sourceKind: line.sourceKind,
      claimId: line.claimId ?? null,
      chargeId: line.chargeId ?? null,
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    }));

    const newId = await createBill(
      {
        customerCode: data.customerCode,
        customerName: data.customerName,
        lines,
        notes: data.notes ?? null,
      },
      user.userId,
    );

    const bill = await getBillById(newId);

    logActionAudit(user, {
      action: 'CREATE', module: 'customer-bills', recordTable: 'fc_customer_bills', recordId: String(newId),
      summary: `Created bill ${bill?.billRef ?? newId} for ${data.customerName} — SGD ${(bill?.totalAmount ?? 0).toFixed(2)}`,
    }).catch((e) => console.error('[customer-bills POST] audit failed:', e));

    return NextResponse.json({ success: true, data: bill }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-bills POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create customer bill' }, { status: 500 });
  }
}
