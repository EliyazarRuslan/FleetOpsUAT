import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('RA FMP', {
      'VehicleNo': 'vehicleNo', 'Customer Name': 'customer', 'Model': 'model',
      'Workshop FMP': 'workshopFmp', 'Servicing Interval (Months)': 'intervalMonths',
      'Next Servicing Date': 'nextServiceDate', 'CCE': 'cce',
      'Servicing\nCannot Miss': 'cannotMiss',
    }, ['Next Servicing Date', 'Last Servicing Date']);
    return NextResponse.json({ success: true, data });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
