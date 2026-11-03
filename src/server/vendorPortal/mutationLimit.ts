// Per-vendor-user throttles on the vendor write routes (security review M5):
// generous enough for real editing, tight enough to stop a scripted flood.
// Each action has its own counter so autosaving drafts never blocks a submit.
import type { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { vendorJson } from './guard';

const WINDOW_MS = 15 * 60 * 1000;

export const VENDOR_MUTATION_LIMITS = {
  draft: 120,
  decide: 30, // submit / amend / withdraw
  supplementary: 10,
  'ready-return': 30,
  'estimated-ready': 30,
} as const;

export type VendorMutation = keyof typeof VENDOR_MUTATION_LIMITS;

/** 429 with Retry-After when this vendor user is over the action's limit; null otherwise. */
export async function limitVendorMutation(action: VendorMutation, vendorUserId: string): Promise<NextResponse | null> {
  const rl = await checkRateLimit(`vendor-mut:${action}:${vendorUserId}`, { max: VENDOR_MUTATION_LIMITS[action], windowMs: WINDOW_MS });
  if (rl.allowed) return null;
  return vendorJson(
    { success: false, error: 'Too many changes in a short time — please wait a few minutes' },
    { status: 429, headers: { 'Retry-After': String(Math.max(1, Math.ceil(rl.resetIn / 1000))) } },
  );
}
