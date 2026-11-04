import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { db } from '@/server/db';
import { resolveWebUserId } from '@/lib/mobile/resolveWebUserId';
import { recordRentalEvent } from '@/server/rentalEvents';
import { guardMobileBooking, holdResponseExtra } from '@/server/accidents/bookingHold';
import { consumePreOpen } from '@/server/preopen/consume';
import { guardMobilePreOpen, preOpenResponseExtra, recordPreOpenWarning, type PreOpenGuard } from '@/server/preopen/guard';
import type { PreopenActor } from '@/server/preopen/events';

/**
 * POST /api/mobile/rentals/check-out
 *
 * Mobile (bearer-auth) wrapper around the shared rental-event ledger. Records a
 * CHECK_OUT — the vehicle handed to a customer — capturing odometer, fuel
 * level, a condition checklist, notes, photos, and the customer's confirmation.
 *
 * This mirrors the WEB cookie route (built concurrently) but authenticates via
 * the mobile JWT. `performed_by` is the web `users.id` resolved from the mobile
 * user's email — the two always match.
 */

const checklistSchema = z
  .object({
    tyres: z.boolean().optional(),
    body: z.boolean().optional(),
    interior: z.boolean().optional(),
    fuelCap: z.boolean().optional(),
    spare: z.boolean().optional(),
    docs: z.boolean().optional(),
  })
  .optional();

const bodySchema = z.object({
  vehicleNumber: z.string().trim().min(1, 'Vehicle number is required').max(50),
  bookingId: z.string().max(100).optional(),
  mileage: z.number().int().min(0).max(9_999_999).optional(),
  fuelLevel: z.string().max(20).optional(),
  checklist: checklistSchema,
  notes: z.string().max(2000).optional(),
  // /uploads/* paths only — same allowlist as detailing reports (anti-XSS).
  photoUrls: z
    .array(z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'))
    .max(20)
    .optional(),
  customerConfirmed: z.boolean().optional(),
  customerName: z.string().max(255).optional(),
});

const WHERE = 'Mobile rental check-out';

/**
 * Pre-open after the hand-out is recorded (plan Task 4.5): a warned hand-out
 * writes a WARN event; a clear one consumes the QC pass (`job:<id>` for a
 * verified Command Center job, else `event:<id>`). CLEAR (flag off, schema
 * absent) and SAME_HANDOVER do nothing. No override on the phone. Never throws.
 */
async function afterPreOpenHandover(guard: PreOpenGuard, actor: PreopenActor, plate: string, eventId: number): Promise<void> {
  if (!guard.ok || !guard.state || guard.state.kind === 'SAME_HANDOVER') return;
  const ref = guard.handoverRef ?? `event:${eventId}`;
  if (guard.mode === 'warn') {
    await recordPreOpenWarning(guard, actor, { where: WHERE, ref });
    return;
  }
  await consumePreOpen({ plate, kind: 'RENTAL_CHECK_OUT', ref, actor, guardKind: guard.state.kind });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request body' },
        { status: 400 },
      );
    }
    const data = parsed.data;

    const performedBy = await resolveWebUserId(mobileUser.email);
    if (performedBy == null) {
      return NextResponse.json(
        { success: false, error: 'No matching web account found for your email.' },
        { status: 400 },
      );
    }

    // Fold the customer confirmation into the checklist payload so the v1
    // "customer confirmed" stand-in is preserved without a signature canvas.
    const vehicle = await db.vehicle.findUnique({
      where: { vehicleNumber: data.vehicleNumber },
      select: { id: true },
    });
    if (!vehicle) {
      return NextResponse.json(
        { success: false, error: `Vehicle ${data.vehicleNumber} not found` },
        { status: 404 },
      );
    }

    // Accident booking guard (flag-gated). No override on the phone: a block
    // tells the CCR to ask the office.
    const holdGuard = await guardMobileBooking([data.vehicleNumber]);
    if (!holdGuard.ok) return holdGuard.response;
    // Pre-open guard (flag-gated). The phone sends the Command Center job id
    // as bookingId; the guard honours it only once verified server-side (a
    // live rental job on this plate that this CCR holds a pair on).
    const preOpenGuard = await guardMobilePreOpen(data.vehicleNumber, {
      jobId: data.bookingId ?? null,
      assignee: { fullName: mobileUser.fullName, email: mobileUser.email },
    });
    if (!preOpenGuard.ok) return preOpenGuard.response;

    const checklist: Record<string, boolean | string> = { ...(data.checklist ?? {}) };
    if (data.customerConfirmed != null) checklist.customerConfirmed = data.customerConfirmed;
    if (data.customerName) checklist.customerName = data.customerName;
    if (data.photoUrls && data.photoUrls.length > 0) {
      checklist.photoUrls = data.photoUrls.join(',');
    }

    const eventId = await recordRentalEvent({
      eventType: 'CHECK_OUT',
      assetId: vehicle.id,
      bookingId: data.bookingId ?? null,
      vehicleStatus: 'SHORT_TERM',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist: Object.keys(checklist).length > 0 ? checklist : null,
      customerSignature: data.customerConfirmed ? `Confirmed: ${data.customerName ?? 'Customer'}` : null,
      notes: data.notes ?? null,
      performedBy,
    });

    await afterPreOpenHandover(preOpenGuard, { userId: performedBy, mobileUserId: mobileUser.id }, data.vehicleNumber, eventId);

    // preOpenWarning sits inside data: mobileApi.post returns json.data only.
    return NextResponse.json({
      success: true, data: { eventId, ...preOpenResponseExtra(preOpenGuard) }, ...holdResponseExtra(holdGuard),
    });
  } catch (err) {
    console.error('[mobile rentals/check-out] failed:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to record check-out' },
      { status: 500 },
    );
  }
}
