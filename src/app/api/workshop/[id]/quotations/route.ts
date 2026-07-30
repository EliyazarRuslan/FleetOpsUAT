import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
import { WORKSHOP_WRITE_ROLES } from '../../access';
import { db } from '@/server/db';
import {
  listQuotationsForJob,
  hasApprovedQuotation,
  insertQuotation,
  getQuotationById,
} from '@/server/workshopQuotations';
import * as engine from '@/server/workflow';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

const GST_RATE = 0.09; // Singapore GST

const itemSchema = z.object({
  description: z.string().min(1).max(500),
  quantity: z.number().positive().max(99_999),
  unitPrice: z.number().min(0).max(9_999_999),
  itemType: z.string().min(1).max(20).optional(),
});

const createSchema = z.object({
  items: z.array(itemSchema).min(1).max(50),
  notes: z.string().max(2000).optional(),
  validUntil: z.union([z.iso.date(), z.iso.datetime()]).optional(),
  /** Route this quotation to a specific approver (Settings → Approvals pool). */
  approverId: z.number().int().positive().optional(),
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Q-yyMMdd-XXXX (4 random hex chars) */
function generateQuotationRef(): string {
  const now = new Date();
  const yy = String(now.getFullYear() % 100).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `Q-${yy}${mm}${dd}-${randomBytes(2).toString('hex').toUpperCase()}`;
}

/** GET /api/workshop/[id]/quotations — list quotations (with items), newest first. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'workshop', { legacyRoles: WORKSHOP_WRITE_ROLES });

    const { id } = await params;
    const job = await db.workshopJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) return NextResponse.json({ success: false, error: 'Workshop job not found' }, { status: 404 });

    const data = await listQuotationsForJob(id);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('Failed to load workshop quotations:', error);
    return NextResponse.json({ success: false, error: 'Failed to load quotations' }, { status: 500 });
  }
}

/** POST /api/workshop/[id]/quotations — create a quotation for a workshop job. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'workshop', 'submit-quotation', {
      legacyRoles: WORKSHOP_WRITE_ROLES,
    });

    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const job = await db.workshopJob.findUnique({
      where: { id },
      include: { vehicle: { select: { vehicleNumber: true, customerName: true } } },
    });
    if (!job) return NextResponse.json({ success: false, error: 'Workshop job not found' }, { status: 404 });
    if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
      return NextResponse.json(
        { success: false, error: `Cannot add a quotation to a ${job.status.toLowerCase()} job` },
        { status: 400 },
      );
    }

    // Compute line totals + GST in integer cents to avoid floating-point drift.
    const lineCents = parsed.data.items.map((item) => Math.round(item.quantity * item.unitPrice * 100));
    const items = parsed.data.items.map((item, index) => ({
      itemType: item.itemType ?? 'OTHER',
      description: item.description,
      quantity: item.quantity,
      unitPrice: round2(item.unitPrice),
      totalPrice: lineCents[index] / 100,
    }));
    const subtotalCents = lineCents.reduce((sum, cents) => sum + cents, 0);
    const taxCents = Math.round(subtotalCents * GST_RATE);
    const totalCents = subtotalCents + taxCents;
    const subtotal = subtotalCents / 100;
    const taxAmount = taxCents / 100;
    const totalAmount = totalCents / 100;

    // A new quotation after an APPROVED one is an additional quotation.
    const isAdditional = await hasApprovedQuotation(id);

    const quotationId = await insertQuotation({
      quotationRef: generateQuotationRef(),
      workshopJobId: id,
      woNum: job.workOrderNumber ? job.workOrderNumber.slice(0, 30) : null,
      vehicleRegno: job.vehicle.vehicleNumber.slice(0, 20),
      customerName: job.vehicle.customerName ?? null,
      subtotal,
      taxAmount,
      totalAmount,
      validUntil: parsed.data.validUntil ? parsed.data.validUntil.slice(0, 10) : null,
      notes: parsed.data.notes ?? null,
      createdBy: user.userId,
      assignedApprover: parsed.data.approverId ?? null,
      items,
    });

    await db.workshopJob.update({
      where: { id },
      data: {
        quotationStatus: 'PENDING',
        quotationAmount: totalAmount,
        ...(isAdditional && job.status !== 'ADDITIONAL_QUOTE' ? { status: 'ADDITIONAL_QUOTE' } : {}),
      },
    });

    // Start the QUOTATION approval workflow. Best-effort: the engine may not be
    // seeded in every environment, and a quotation must never fail to be created
    // because of the workflow layer — so we swallow any engine error here.
    try {
      const started = await engine.startInstance({
        objectType: 'QUOTATION',
        objectId: String(quotationId),
        initiatedBy: user.userId,
      });
      if (!started.success) {
        console.error('Failed to start QUOTATION workflow:', started.error);
      }
    } catch (engineError) {
      console.error('Failed to start QUOTATION workflow:', engineError);
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'workshop', recordTable: 'quotations', recordId: String(quotationId),
      summary: `Submitted quotation for ${job.vehicle.vehicleNumber} — $${totalAmount.toFixed(2)}`,
    }).catch((e) => console.error('[workshop quotations POST] audit failed:', e));

    const data = await getQuotationById(quotationId);
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('Failed to create workshop quotation:', error);
    return NextResponse.json({ success: false, error: 'Failed to create quotation' }, { status: 500 });
  }
}
