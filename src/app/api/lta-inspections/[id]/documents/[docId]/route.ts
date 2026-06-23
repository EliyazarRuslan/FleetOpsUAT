import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { deleteFile } from '@/lib/file-storage';

/**
 * DELETE /api/lta-inspections/[id]/documents/[docId]
 *
 * Removes a single LTA inspection document — DB row + the file on disk.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; docId: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id, docId } = await params;

    const readPool = await getReadPool();
    const found = await readPool.request()
      .input('docId', sql.NVarChar(100), docId)
      .input('lta_id', sql.NVarChar(100), id)
      .query(`
        SELECT TOP (1) filename FROM fc_lta_inspection_documents
        WHERE id = @docId AND lta_inspection_id = @lta_id
      `);
    if (found.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Document not found' }, { status: 404 });
    }

    const writePool = await getPool();
    await writePool.request()
      .input('docId', sql.NVarChar(100), docId)
      .input('lta_id', sql.NVarChar(100), id)
      .query(`
        DELETE FROM fc_lta_inspection_documents
        WHERE id = @docId AND lta_inspection_id = @lta_id
      `);

    await deleteFile(found.recordset[0].filename as string);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta documents DELETE]', error);
    return NextResponse.json({ success: false, error: 'Delete failed' }, { status: 500 });
  }
}
