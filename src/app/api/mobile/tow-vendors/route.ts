import { NextRequest, NextResponse } from 'next/server';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/tow-vendors
 *
 * Active vendors, ordered by name. Mobile-friendly DTO (camelCase keys).
 */

interface TowVendorDto {
  id: string;
  name: string;
  phone: string | null;
  coverageArea: string | null;
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('active', sql.Bit, true)
      .query(`
        SELECT id, name, phone, coverage_area
        FROM fc_tow_vendors
        WHERE active = @active
        ORDER BY name ASC
      `);

    const data: TowVendorDto[] = result.recordset.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone ?? null,
      coverageArea: r.coverage_area ?? null,
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/tow-vendors]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load tow vendors' },
      { status: 500 },
    );
  }
}
