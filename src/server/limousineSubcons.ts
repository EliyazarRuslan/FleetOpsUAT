import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { isMissingTable } from '@/server/limousineOptions';

export const SUBCONS_MISSING_TABLE_ERROR = 'Subcon Rates are not set up yet — run scripts/add-limousine-subcon-rates-tables.ts';

/** Error response shared by the /api/limousine/subcons routes. */
export function subconsFail(error: unknown, action: string) {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({ success: false, error: SUBCONS_MISSING_TABLE_ERROR }, { status: 503 });
  console.error(`[limousine subcons] failed to ${action}:`, error);
  return NextResponse.json({ success: false, error: `Failed to ${action}` }, { status: 500 });
}
