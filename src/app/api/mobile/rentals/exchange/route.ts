import { NextRequest, NextResponse } from 'next/server';
import { todaySg } from '@/lib/sgTime';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { resolveWebUserId } from '@/lib/mobile/resolveWebUserId';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { recordRentalEvent, type RentalEventType } from '@/server/rentalEvents';
import { issueVoucher } from '@/server/voucherIssue';
import { guardMobileBooking, holdResponseExtra } from '@/server/accidents/bookingHold';
import { consumePreOpen, lapsePreOpen } from '@/server/preopen/consume';
import { guardMobilePreOpen, preOpenResponseExtra, recordPreOpenWarning, type PreOpenGuard } from '@/server/preopen/guard';
import type { PreopenActor } from '@/server/preopen/events';

/**
 * POST /api/mobile/rentals/exchange  (mobile bearer auth)
 *
 * Field-staff twin of /api/rentals/exchange. Same request/response shape;
 * authenticates via the mobile JWT and resolves `performed_by` from the mobile
 * user's email → web `users.id` (the two always match).
 */

const exchangeSchema = z.object({
  outgoingVehicle: z.string().trim().min(1, 'Outgoing vehicle is required').max(50),
  incomingVehicle: z.string().trim().min(1, 'Incoming vehicle is required').max(50),
  customerCode: z.string().max(50).optional(),
  customerName: z.string().max(255).optional(),
  mileage: z.number().int().nonnegative().max(9_999_999).optional(),
  fuelLevel: z.string().max(20).optional(),
  reason: z.string().max(255).optional(),
  notes: z.string().max(1000).optional(),
  issueVoucher: z.boolean().optional(),
});

const EXCHANGE_IN = 'EXCHANGE_IN' as RentalEventType;
const EXCHANGE_OUT = 'EXCHANGE_OUT' as RentalEventType;

const WHERE = 'Mobile rental exchange';

/**
 * Pre-open after the exchange is recorded (plan Task 4.5): a warned exchange
 * writes a WARN event; a clear one consumes the incoming plate's QC pass on
 * `exchange:<ref>`. CLEAR (flag off, schema absent) does nothing. No override
 * on the phone. Never throws.
 */
async function afterPreOpenExchange(guard: PreOpenGuard, actor: PreopenActor, plate: string, exchangeRef: string): Promise<void> {
  if (!guard.ok || !guard.state || guard.state.kind === 'SAME_HANDOVER') return;
  const ref = `exchange:${exchangeRef}`;
  if (guard.mode === 'warn') {
    await recordPreOpenWarning(guard, actor, { where: WHERE, ref });
    return;
  }
  await consumePreOpen({ plate, kind: 'EXCHANGE', ref, actor, guardKind: guard.state.kind });
}

function newExchangeRef(): string {
  const ymd = todaySg().replace(/-/g, '');
  return `EXC-${ymd}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const json = await request.json().catch(() => null);
    const parsed = exchangeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request body' },
        { status: 400 },
      );
    }
    const data = parsed.data;

    if (data.outgoingVehicle === data.incomingVehicle) {
      return NextResponse.json(
        { success: false, error: 'Outgoing and incoming vehicles must differ' },
        { status: 400 },
      );
    }

    const performedBy = await resolveWebUserId(mobileUser.email);
    if (performedBy == null) {
      return NextResponse.json(
        { success: false, error: 'No matching web account found for your email.' },
        { status: 400 },
      );
    }

    const [outgoing, incoming] = await Promise.all([
      db.vehicle.findUnique({ where: { vehicleNumber: data.outgoingVehicle }, select: { id: true } }),
      db.vehicle.findUnique({ where: { vehicleNumber: data.incomingVehicle }, select: { id: true } }),
    ]);
    if (!outgoing) {
      return NextResponse.json(
        { success: false, error: `Outgoing vehicle ${data.outgoingVehicle} not found` },
        { status: 404 },
      );
    }
    if (!incoming) {
      return NextResponse.json(
        { success: false, error: `Incoming vehicle ${data.incomingVehicle} not found` },
        { status: 404 },
      );
    }

    // Accident booking guard (flag-gated): only the incoming vehicle goes out;
    // no override on the phone.
    const holdGuard = await guardMobileBooking([data.incomingVehicle]);
    if (!holdGuard.ok) return holdGuard.response;
    // Pre-open guard (flag-gated): the incoming vehicle only, no job key.
    const preOpenGuard = await guardMobilePreOpen(data.incomingVehicle);
    if (!preOpenGuard.ok) return preOpenGuard.response;

    const exchangeRef = newExchangeRef();
    const linkNote = (label: string): string => {
      const reason = data.reason ? ` — ${data.reason}` : '';
      const extra = data.notes ? ` (${data.notes})` : '';
      return `[${exchangeRef}] ${label}: ${data.outgoingVehicle} → ${data.incomingVehicle}${reason}${extra}`;
    };
    const checklist: Record<string, string> = { exchangeRef };
    if (data.customerCode) checklist.customerCode = data.customerCode;
    if (data.customerName) checklist.customerName = data.customerName;

    const outgoingEventId = await recordRentalEvent({
      eventType: EXCHANGE_IN,
      assetId: outgoing.id,
      vehicleStatus: 'AVAILABLE',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist,
      notes: linkNote('Exchange in'),
      performedBy,
    });

    await recordRentalEvent({
      eventType: EXCHANGE_OUT,
      assetId: incoming.id,
      vehicleStatus: 'SHORT_TERM',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist,
      notes: linkNote('Exchange out'),
      performedBy,
    });

    const preOpenActor = { userId: performedBy, mobileUserId: mobileUser.id };
    // Pre-open (owner decision Q1): the outgoing car's EXCHANGE_IN is a physical
    // return and lapses its unconsumed QC pass. Flag off = immediate no-op.
    await lapsePreOpen({ plate: data.outgoingVehicle, ref: `event:${outgoingEventId}`, actor: preOpenActor })
      .catch((e) => console.error('[mobile rentals/exchange] pre-open lapse failed:', e));
    await afterPreOpenExchange(preOpenGuard, preOpenActor, data.incomingVehicle, exchangeRef);

    await Promise.all([
      changeVehicleStatus({
        vehicleId: outgoing.id,
        newCode: 'AVAILABLE',
        source: 'RENTAL_EXCHANGE',
        actorUserId: performedBy,
        notes: linkNote('Exchange in'),
      }).catch(() => {}),
      changeVehicleStatus({
        vehicleId: incoming.id,
        newCode: 'SHORT_TERM',
        source: 'RENTAL_EXCHANGE',
        actorUserId: performedBy,
        notes: linkNote('Exchange out'),
      }).catch(() => {}),
    ]);

    let voucherRef: string | undefined;
    if (data.issueVoucher) {
      try {
        const voucher = await issueVoucher({
          customerCode: data.customerCode,
          customerName: data.customerName,
          voucherType: 'EXCHANGE',
          description: `Exchange voucher ${exchangeRef}: ${data.outgoingVehicle} → ${data.incomingVehicle}`,
          createdBy: performedBy,
        });
        voucherRef = voucher.voucherRef;
      } catch (err) {
        console.error('[mobile rentals/exchange] voucher issue failed:', err);
      }
    }

    // preOpenWarning sits inside data: mobileApi.post returns json.data only.
    return NextResponse.json({
      success: true, data: { exchangeRef, voucherRef, ...preOpenResponseExtra(preOpenGuard) }, ...holdResponseExtra(holdGuard),
    }, { status: 201 });
  } catch (err) {
    console.error('[mobile rentals/exchange] failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to record exchange' }, { status: 500 });
  }
}
