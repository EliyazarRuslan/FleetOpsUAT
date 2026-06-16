import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import {
  createClaim,
  attachClaimPhotos,
  reconcileClaimPhotos,
  listClaims,
} from '@/server/customerClaims';
import type { CustomerClaimDto } from '@/lib/mobile/types';

/**
 * Mobile customer-claims endpoint (Module F — Claims / Billing / Incentives).
 *
 *   POST  capture a claim raised by the runner (ERP / PARKING / PETROL / DAMAGES)
 *   GET   list THIS mobile user's claims
 *
 * Mirrors the detailing-reports route: bearer auth via getMobileUserFromRequest,
 * Zod-validated body, clientClaimId idempotency (handled inside createClaim),
 * /uploads/ photo-path validation, and the standard ApiResponse envelope.
 */

// App-relative upload paths only — these render as <img src>/<a href> in the
// dashboard, so arbitrary urls (javascript:, external hosts) are stored XSS.
const photoUrlSchema = z
  .array(
    z
      .string()
      .max(500)
      .regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'),
  )
  .max(20)
  .optional();

const claimSchema = z.object({
  category: z.enum(['ERP', 'PARKING', 'PETROL', 'DAMAGES']),
  amount: z.number().positive('Amount must be a positive number'),
  description: z.string().max(1000).optional(),
  vehicleId: z.string().max(100).optional(),
  jobId: z.string().max(100).optional(),
  breakdownId: z.string().max(100).optional(),
  recoveryId: z.number().int().optional(),
  clientClaimId: z.string().max(100).optional(),
  customerCode: z.string().max(50).optional(),
  customerName: z.string().max(255).optional(),
  photoUrls: photoUrlSchema,
});

export async function POST(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = claimSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }
    const data = parsed.data;

    // Mint (or re-read, when clientClaimId repeats) the claim. The service is
    // idempotent on (mobile_user_id + client_claim_id).
    const claim = await createClaim({
      category: data.category,
      amount: data.amount,
      description: data.description ?? null,
      mobileUserId: mobileUser.id,
      claimantName: mobileUser.fullName,
      claimantEmail: mobileUser.email,
      vehicleId: data.vehicleId ?? null,
      jobId: data.jobId ?? null,
      breakdownId: data.breakdownId ?? null,
      recoveryId: data.recoveryId ?? null,
      customerCode: data.customerCode ?? null,
      customerName: data.customerName ?? null,
      clientClaimId: data.clientClaimId ?? null,
      source: 'MOBILE',
    });

    if (data.photoUrls && data.photoUrls.length > 0) {
      await attachClaimPhotos(claim.id, data.photoUrls);
    }

    // Link any photos uploaded separately (with only a clientClaimId) before
    // this claim landed.
    if (data.clientClaimId) {
      await reconcileClaimPhotos(mobileUser.id, data.clientClaimId, claim.id);
    }

    return NextResponse.json({
      success: true,
      data: { id: claim.id, claimRef: claim.claimRef },
    });
  } catch (error) {
    console.error('[customer-claims] POST error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit claim' },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const claims = await listClaims({ mobileUserId: mobileUser.id });

    const data: CustomerClaimDto[] = claims.map((claim) => ({
      id: claim.id,
      claimRef: claim.claimRef,
      category: claim.category,
      amount: claim.amount,
      description: claim.description,
      status: claim.status,
      createdAt: claim.createdAt,
      photoUrls: claim.photos.map((photo) => photo.url),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[customer-claims] GET error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load claims' },
      { status: 500 },
    );
  }
}
