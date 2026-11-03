import { NextRequest, NextResponse } from 'next/server';
import { getPlatformPool, sql } from '@/lib/platformdb';
import { todaySg } from '@/lib/sgTime';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';
import { quotationStatusClause } from './statusFilter';

const WRITE_ROLES: Role[] = ['super_admin', 'branch_manager', 'customer_service', 'finance', 'cce'];

export async function GET(req: NextRequest) {
  try {
    // Login-only pre-v2, so no legacyRoles: legacy mode is unchanged and v2
    // mode requires Quotations view.
    await requireModuleView(req, 'quotations');

    const pool = await getPlatformPool();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || '';
    const customerCode = searchParams.get('customer_code') || '';
    const page = parseInt(searchParams.get('page') || '1');
    const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 200);

    const statusClause = quotationStatusClause(status);
    let where = `1=1${statusClause.sql}`;
    if (customerCode) where += ' AND q.customer_code = @customerCode';

    const countReq = pool.request();
    if (statusClause.param) countReq.input('status', sql.VarChar, statusClause.param);
    if (customerCode) countReq.input('customerCode', sql.VarChar, customerCode);
    const countResult = await countReq.query(
      `SELECT COUNT(*) as total FROM quotations q WHERE ${where}`
    );
    const total = countResult.recordset[0].total;

    const dataReq = pool.request();
    if (statusClause.param) dataReq.input('status', sql.VarChar, statusClause.param);
    if (customerCode) dataReq.input('customerCode', sql.VarChar, customerCode);
    const offset = (page - 1) * limit;
    dataReq.input('offset', sql.Int, offset);
    dataReq.input('limit', sql.Int, limit);

    const result = await dataReq.query(`
      SELECT q.*,
        (SELECT COUNT(*) FROM quotation_items qi WHERE qi.quotation_id = q.id) as item_count
      FROM quotations q
      WHERE ${where}
      ORDER BY q.created_at DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    return NextResponse.json({
      quotations: result.recordset,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Quotations GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch quotations' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const currentUser = await requireModuleCreate(req, 'quotations', { legacyRoles: WRITE_ROLES });

    const [pool, body] = await Promise.all([getPlatformPool(), req.json()]);

    const today = todaySg().replace(/-/g, '');
    const seqResult = await pool.request()
      .input('prefix', sql.VarChar, `QT-${today}-`)
      .query(`
        SELECT TOP 1 quotation_ref FROM quotations
        WHERE quotation_ref LIKE @prefix + '%'
        ORDER BY quotation_ref DESC
      `);

    let seq = 1;
    if (seqResult.recordset.length > 0) {
      const lastRef = seqResult.recordset[0].quotation_ref as string;
      const lastSeq = parseInt(lastRef.split('-').pop() || '0');
      seq = lastSeq + 1;
    }
    const quotationRef = `QT-${today}-${String(seq).padStart(4, '0')}`;

    const items: Array<{
      item_type: string;
      description: string;
      quantity: number;
      unit_price: number;
      sort_order?: number;
    }> = body.items || [];

    const subtotal = items.reduce(
      (sum, item) => sum + item.quantity * item.unit_price,
      0
    );
    const taxAmount = Math.round(subtotal * 0.09 * 100) / 100;
    const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;

    const transaction = pool.transaction();
    await transaction.begin();

    try {
      const insertQ = transaction.request();
      insertQ
        .input('quotation_ref', sql.VarChar(50), quotationRef)
        .input('wo_num', sql.VarChar(50), body.wo_num || null)
        .input('recovery_id', sql.Int, body.recovery_id || null)
        .input('customer_code', sql.VarChar(50), body.customer_code || null)
        .input('customer_name', sql.VarChar(200), body.customer_name || null)
        .input('asset_id', sql.VarChar(50), body.asset_id || null)
        .input('vehicle_regno', sql.VarChar(50), body.vehicle_regno || null)
        .input('subtotal', sql.Decimal(18, 2), subtotal)
        .input('tax_amount', sql.Decimal(18, 2), taxAmount)
        .input('total_amount', sql.Decimal(18, 2), totalAmount)
        .input('status', sql.VarChar(20), 'draft')
        .input('valid_until', sql.Date, body.valid_until || null)
        .input('notes', sql.NVarChar(sql.MAX), body.notes || null)
        .input('created_by', sql.Int, currentUser.userId);

      const qResult = await insertQ.query(`
        INSERT INTO quotations (quotation_ref, wo_num, recovery_id, customer_code, customer_name, asset_id, vehicle_regno, subtotal, tax_amount, total_amount, status, valid_until, notes, created_by, created_at, updated_at)
        OUTPUT INSERTED.id
        VALUES (@quotation_ref, @wo_num, @recovery_id, @customer_code, @customer_name, @asset_id, @vehicle_regno, @subtotal, @tax_amount, @total_amount, @status, @valid_until, @notes, @created_by, GETDATE(), GETDATE())
      `);

      const quotationId = qResult.recordset[0].id;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const itemReq = transaction.request();
        itemReq
          .input('quotation_id', sql.Int, quotationId)
          .input('item_type', sql.VarChar(20), item.item_type || 'other')
          .input('description', sql.NVarChar(500), item.description)
          .input('quantity', sql.Decimal(18, 2), item.quantity)
          .input('unit_price', sql.Decimal(18, 2), item.unit_price)
          .input('total_price', sql.Decimal(18, 2), item.quantity * item.unit_price)
          .input('sort_order', sql.Int, item.sort_order ?? i + 1);

        // Sequential: mssql transactions require serial query execution per connection.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        await itemReq.query(`
          INSERT INTO quotation_items (quotation_id, item_type, description, quantity, unit_price, total_price, sort_order, created_at)
          VALUES (@quotation_id, @item_type, @description, @quantity, @unit_price, @total_price, @sort_order, GETDATE())
        `);
      }

      await transaction.commit();

      logActionAudit(currentUser, {
        action: 'CREATE', module: 'quotations', recordTable: 'quotations', recordId: String(quotationId),
        summary: `Created quotation ${quotationRef} for ${body.vehicle_regno || body.customer_name || 'customer'} — SGD ${totalAmount.toFixed(2)}`,
      }).catch((e) => console.error('[quotations POST] audit failed:', e));

      return NextResponse.json(
        { id: quotationId, quotation_ref: quotationRef, message: 'Quotation created' },
        { status: 201 }
      );
    } catch (txError) {
      await transaction.rollback();
      throw txError;
    }
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Quotations POST error:', error);
    return NextResponse.json({ error: 'Failed to create quotation' }, { status: 500 });
  }
}
