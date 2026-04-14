import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('Car Track', {
      'GBCR Fleet Check': 'vehicle', 'Company': 'company', 'Contract End': 'contractEnd',
      'Check Vehicle Number': 'checkVehicle', 'Contract State': 'contractState', 'Client Name': 'clientName',
    }, ['Contract End', 'Anniversary Date']);
    return NextResponse.json({ success: true, data });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
