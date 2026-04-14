import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('LTA Inspection (07 APR 2026)', {
      'Vehicle': 'vehicle', 'Status': 'status', 'Inspection Opendate': 'openDate',
      'OpenDate-1 \nDeduction DaysLeft': 'daysLeft', 'Servicing Due \n Days left': 'svcDays',
      'CCE': 'cce', 'Customer': 'customer', 'Remarks': 'remarks', 'Model': 'model',
    }, ['Inspection Opendate', 'Last Servicing Date']);
    return NextResponse.json({ success: true, data });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
