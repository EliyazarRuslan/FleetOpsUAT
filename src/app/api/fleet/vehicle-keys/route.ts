import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('Vehicle Key', {
      '£744.00': 'vehicle', 'Key Issue to Customer Remote Only': 'remoteKey',
      'Customer Manual Key Only': 'manualKey', 'Digtial Key': 'digitalKey',
      'Customer': 'customer', 'Status': 'status', 'Missing Key': 'missingKey',
    });
    return NextResponse.json({ success: true, data: data.slice(0, 500) });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
