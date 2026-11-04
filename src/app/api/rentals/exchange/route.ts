import { NextRequest, NextResponse } from 'next/server';
import { todaySg } from '@/lib/sgTime';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { recordRentalEvent, type RentalEventType } from '@/server/rentalEvents';
import { issueVoucher } from '@/server/voucherIssue';
import { logActionAudit } from '@/server/audit';
import { guardBooking, holdResponseExtra, recordBookingOverride } from '@/server/accidents/bookingHold';
import { consumePreOpen, lapsePreOpen } from '@/server/preopen/consume';
import {
  guardPreOpen, preOpenResponseExtra, recordPreOpenOverride, recordPreOpenWarning, type PreOpenGuard,
} from '@/server/preopen/guard';
import type { AuthUser } from '@/types/auth';

/**
 * POST /api/rentals/exchange  (web cookie auth)
 *
 * Swap a customer's vehicle for another. Records TWO rental_events rows linked
 * by a shared exchangeRef carried in `notes`:
 *   - EXCHANGE_IN  on the OUTGOING vehicle (returned by the customer)
 *   - EXCHANGE_OUT on the INCOMING vehicle (handed over to the customer)
 * Then transitions both vehicle statuses (best-effort) and optionally issues an
 * EXCHANGE voucher.
 *
 * Mirrors the conventions of /api/rentals/check-out (same agent module).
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

// The rental_events.event_type column is free-form NVarChar; the shared
// recordRentalEvent type is narrowed to the rental lifecycle pair, so the
// exchange verbs are cast deliberately at the call boundary.
const EXCHANGE_IN = 'EXCHANGE_IN' as RentalEventType;
const EXCHANGE_OUT = 'EXCHANGE_OUT' as RentalEventType;

const WHERE = 'Rental exchange';

/**
 * Pre-open after the exchange is recorded (plan Task 4.4): a warned exchange
 * writes a WARN event; a clear or overridden one consumes the incoming plate's
 * QC pass on `exchange:<ref>`. CLEAR (flag off, schema absent) does nothing.
 * Neither call throws.
 */
async function afterPreOpenExchange(guard: PreOpenGuard, user: AuthUser, plate: string, exchangeRef: string): Promise<void> {
  if (!guard.ok || !guard.state || guard.state.kind === 'SAME_HANDOVER') return;
  const actor = { userId: user.userId };
  const ref = `exchange:${exchangeRef}`;
  if (guard.mode === 'warn') {
    await recordPreOpenWarning(guard, actor, { where: WHERE, ref });
    return;
  }
  await consumePreOpen({ plate, kind: guard.override ? 'OVERRIDE' : 'EXCHANGE', ref, actor, guardKind: guard.state.kind });
}

function newExchangeRef(): string {
  const ymd = todaySg().replace(/-/g, '');
  return `EXC-${ymd}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Web caller is the Open Rentals ExchangeButton; the mobile twin lives on
    // /api/mobile/rentals/exchange with bearer auth.
    const user = await requireModuleAction(request, 'open-rentals', 'exchange', {
      legacyRoles: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
    });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = exchangeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    if (data.outgoingVehicle === data.incomingVehicle) {
      return NextResponse.json(
        { success: false, error: 'Outgoing and incoming vehicles must differ' },
        { status: 400 },
      );
    }

    // Resolve both vehicles up-front so the exchange is all-or-nothing on lookup.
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

    // Accident booking guard (flag-gated): only the incoming vehicle goes out.
    const holdGuard = await guardBooking(user, [data.incomingVehicle], body.accidentHoldOverride);
    if (!holdGuard.ok) return holdGuard.response;
    // Pre-open guard (flag-gated): the incoming vehicle only, no job key.
    const preOpenGuard = await guardPreOpen(user, data.incomingVehicle, body.preOpenOverride);
    if (!preOpenGuard.ok) return preOpenGuard.response;

    const exchangeRef = newExchangeRef();
    const overrideAuditFailed = await recordBookingOverride(holdGuard, user, { where: WHERE, ref: exchangeRef });
    if (overrideAuditFailed) return overrideAuditFailed;
    const preOpenAuditFailed = await recordPreOpenOverride(preOpenGuard, user, { where: WHERE, ref: exchangeRef });
    if (preOpenAuditFailed) return preOpenAuditFailed;
    const linkNote = (label: string): string => {
      const reason = data.reason ? ` — ${data.reason}` : '';
      const extra = data.notes ? ` (${data.notes})` : '';
      return `[${exchangeRef}] ${label}: ${data.outgoingVehicle} → ${data.incomingVehicle}${reason}${extra}`;
    };
    const checklist: Record<string, string> = { exchangeRef };
    if (data.customerCode) checklist.customerCode = data.customerCode;
    if (data.customerName) checklist.customerName = data.customerName;

    // EXCHANGE_IN — outgoing vehicle returned by the customer.
    const outgoingEventId = await recordRentalEvent({
      eventType: EXCHANGE_IN,
      assetId: outgoing.id,
      vehicleStatus: 'AVAILABLE',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist,
      notes: linkNote('Exchange in'),
      performedBy: user.userId,
    });

    // EXCHANGE_OUT — incoming vehicle handed over to the customer.
    const incomingEventId = await recordRentalEvent({
      eventType: EXCHANGE_OUT,
      assetId: incoming.id,
      vehicleStatus: 'SHORT_TERM',
      mileageReading: data.mileage ?? null,
      fuelLevel: data.fuelLevel ?? null,
      checklist,
      notes: linkNote('Exchange out'),
      performedBy: user.userId,
    });

    // Pre-open (owner decision Q1): the outgoing car's EXCHANGE_IN is a physical
    // return and lapses its unconsumed QC pass. Flag off = immediate no-op.
    await lapsePreOpen({ plate: data.outgoingVehicle, ref: `event:${outgoingEventId}`, actor: { userId: user.userId } })
      .catch((e) => console.error('[rentals exchange] pre-open lapse failed:', e));
    await afterPreOpenExchange(preOpenGuard, user, data.incomingVehicle, exchangeRef);

    logActionAudit(user, {
      action: 'UPDATE', module: 'open-rentals', recordTable: 'rental_events', recordId: String(outgoingEventId),
      summary: `Exchange ${exchangeRef}: returned ${data.outgoingVehicle}, issued ${data.incomingVehicle}`,
    }).catch((e) => console.error('[rentals exchange] audit failed:', e));
    logActionAudit(user, {
      action: 'UPDATE', module: 'open-rentals', recordTable: 'rental_events', recordId: String(incomingEventId),
      summary: `Exchange ${exchangeRef}: issued ${data.incomingVehicle} to replace ${data.outgoingVehicle}`,
    }).catch((e) => console.error('[rentals exchange] audit failed:', e));

    // Transition both statuses — non-blocking, a vehicle may already sit in a
    // non-transition-compatible state.
    await Promise.all([
      changeVehicleStatus({
        vehicleId: outgoing.id,
        newCode: 'AVAILABLE',
        source: 'RENTAL_EXCHANGE',
        actorUserId: user.userId,
        notes: linkNote('Exchange in'),
      }).catch(() => {}),
      changeVehicleStatus({
        vehicleId: incoming.id,
        newCode: 'SHORT_TERM',
        source: 'RENTAL_EXCHANGE',
        actorUserId: user.userId,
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
          createdBy: user.userId,
        });
        voucherRef = voucher.voucherRef;
      } catch (err) {
        console.error('exchange voucher issue failed:', err);
      }
    }

    return NextResponse.json({ success: true, data: { exchangeRef, voucherRef }, ...holdResponseExtra(holdGuard), ...preOpenResponseExtra(preOpenGuard) }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('rental exchange failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to record exchange' }, { status: 500 });
  }
}
