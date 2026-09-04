/**
 * Shared bits of the four Management Dashboard routes. Each tab is gated on its
 * own catalog module (`TAB_MODULES`) so Access Control can grant one tab alone;
 * these roles are only the pre-v2 legacy fallback.
 */
import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import type { Role } from '@/types/auth';
import { WindowError } from '@/server/managementDashboard/filters';

export const DASH_VIEW_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/** Map a route failure to its response — auth status, 400 on a bad window, 500 otherwise. */
export function fail(tab: string, error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }
  if (error instanceof WindowError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 400 });
  }
  console.error(`[management-dashboard/${tab}]`, error);
  return NextResponse.json({ success: false, error: 'Failed to load dashboard' }, { status: 500 });
}
