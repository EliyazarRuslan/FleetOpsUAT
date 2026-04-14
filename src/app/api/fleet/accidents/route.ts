import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('Accident Backlog', {
      'Vehicle Number': 'vehicleNumber', 'MX Accident No': 'accidentNo', 'CCE': 'cce',
      'Claim Type': 'claimType', 'Accident Description': 'description', 'Workshop': 'workshop',
      'No. of Days in WS': 'daysInWs', 'Est Ready Date': 'estReady', 'Date of Accident': 'dateOfAccident',
      'Customer': 'customer', 'Remarks': 'remarks',
    }, ['Est Ready Date', 'Date in WS']);
    return NextResponse.json({ success: true, data });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
