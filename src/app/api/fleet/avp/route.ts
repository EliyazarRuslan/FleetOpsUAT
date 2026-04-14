import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('AVP', {
      'VEHICLE NO.': 'vehicle', 'Customer': 'customer', 'AVP DUE': 'avpDue',
      'AVP going to Due': 'daysTodue', 'VETA Install Date': 'vetaInstall',
      'CCE': 'cce', 'Action': 'action', 'MODEL': 'model',
    }, ['AVP DUE', 'VETA Install Date']);
    return NextResponse.json({ success: true, data });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
