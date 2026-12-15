import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { agreementStatusLabel, type AgreementLookup } from '@/lib/agreementStatus';

export function publicMatch(match: AgreementLookup | { kind: 'skipped' }) {
  if (match.kind === 'unavailable') return { kind: match.kind, reason: match.reason };
  if (match.kind !== 'found') return { kind: match.kind };
  const { kind, agreementNo, status, live } = match;
  return { kind, agreementNo, status, live, statusLabel: agreementStatusLabel(status) };
}

export function reply(status: number, data: unknown) {
  return NextResponse.json(status === 200 ? { success: true, data } : { success: false, error: data },
    { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function failure(error: unknown) {
  if (error instanceof AuthError) return reply(error.status, error.message);
  console.error('[agreement] request failed:', error instanceof Error ? error.message : String(error));
  return reply(500, 'Agreement check failed');
}
