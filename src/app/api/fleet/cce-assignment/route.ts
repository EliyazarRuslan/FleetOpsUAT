import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('CCE Listing', {
      'Sales': 'sales', 'CCE\n Customer': 'cceCustomer', 'Back UP CCE': 'backupCce',
      'Towing Vendor': 'towingVendor', 'Tow Phone Number': 'towPhone',
      'Transport Code': 'transportCode', 'Conditions': 'conditions',
    });
    return NextResponse.json({ success: true, data });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
