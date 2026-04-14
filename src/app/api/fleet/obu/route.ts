import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { readSheet } from '@/server/excel-reader';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const data = readSheet('OBU', {
      'Vehicle': 'vehicle', 'Model': 'model', 'OBU Label': 'obuLabel',
      'Install Date': 'installDate', 'OBU Install By': 'installedBy', 'Location/ Remarks': 'location',
    }, ['Install Date', 'Reg Date']);
    return NextResponse.json({ success: true, data: data.slice(0, 500) });
  } catch { return NextResponse.json({ success: false, error: 'Failed' }, { status: 500 }); }
}
