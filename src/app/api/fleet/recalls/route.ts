import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('Recall Campaign', {
      'VehicleNo': 'vehicleNo', 'Model': 'model', 'Date of Recall': 'recallDate',
      'Vehicle Recall Details': 'details', 'CCE': 'cce', 'Appointment Booked': 'appointmentBooked',
      'Remarks 1': 'remarks',
    }, ['Date of Recall', 'Last Servicing Date']);
    return NextResponse.json({ success: true, data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[recalls]', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
