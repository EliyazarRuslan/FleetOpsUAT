import { NextRequest, NextResponse } from 'next/server';
import { getTokenFromRequest, clearTokenCookie } from '@/lib/auth';

export async function POST(request: NextRequest) {
  const token = getTokenFromRequest(request);
  if (!token) {
    // Already logged out — no-op
    return NextResponse.json({ success: true });
  }
  const response = NextResponse.json({ success: true });
  return clearTokenCookie(response);
}
