import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('Malaysia VEP', {
      'Vehicle No.': 'vehicleNo', 'Type': 'type', 'Status': 'status',
      'VEP Status': 'vepStatus', 'Payment Date': 'paymentDate', 'Expiry Date': 'expiryDate',
    }, ['Payment Date', 'Expiry Date', 'Vehicle Registration Date']);
    return NextResponse.json({ success: true, data: data.slice(0, 500) });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
