/**
 * GET /api/replacements/upload/template
 *
 * Blank .xlsx for the Data Load → Replacement pool loader: a "Replacement
 * Pool" sheet whose header row lists every column the importer reads.
 *
 * Auth: super_admin only (matches the preview / commit routes).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { buildReplacementPoolTemplate } from '@/server/imports/replacementPoolUploadImport';

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const body = new Uint8Array(await buildReplacementPoolTemplate());
    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="replacement_pool_template.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[replacement-pool-template] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to build template' }, { status: 500 });
  }
}
