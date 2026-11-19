import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import { subconsFail } from '@/server/limousineSubcons';

// GET — every subcon, A–Z. The list is fixed: subcons are not added from the app.
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    const result = await pool.request().query<LimousineSubcon>('SELECT id, name FROM dbo.fc_limousine_subcons ORDER BY name');
    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    return subconsFail(error, 'load subcons');
  }
}
