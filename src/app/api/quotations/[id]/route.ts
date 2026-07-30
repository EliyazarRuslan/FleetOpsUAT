import { NextRequest, NextResponse } from 'next/server';
import { getPlatformPool, sql } from '@/lib/platformdb';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const WRITE_ROLES: Role[] = ['super_admin', 'branch_manager', 'customer_service', 'finance', 'cce'];

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireModuleView(req, 'quotations');

    const { id } = await params;
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const pool = await getPlatformPool();

    const result = await pool.request()
      .input('id', sql.Int, numId)
      .query(`
        SELECT q.*
        FROM quotations q
        WHERE q.id = @id
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    }

    const items = await pool.request()
      .input('quotation_id', sql.Int, numId)
      .query(`
        SELECT * FROM quotation_items
        WHERE quotation_id = @quotation_id
        ORDER BY sort_order ASC
      `);

    return NextResponse.json({
      ...result.recordset[0],
      items: items.recordset,
    });
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Quotation GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch quotation' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    // Rewrites line items and totals — gated on module create, not view.
    const user = await requireModuleCreate(req, 'quotations', { legacyRoles: WRITE_ROLES });

    const { id } = await params;
    const numId = parseInt(id, 10);
    if (isNaN(numId) || numId <= 0) {
      return NextResponse.json({ error: 'Invalid ID' }, { status: 400 });
    }
    const pool = await getPlatformPool();
    const body = await req.json();

    const fields: string[] = [];
    const request = pool.request().input('id', sql.Int, numId);

    if (body.wo_num !== undefined) { fields.push('wo_num = @wo_num'); request.input('wo_num', sql.VarChar(50), body.wo_num); }
    if (body.customer_code !== undefined) { fields.push('customer_code = @customer_code'); request.input('customer_code', sql.VarChar(50), body.customer_code); }
    if (body.customer_name !== undefined) { fields.push('customer_name = @customer_name'); request.input('customer_name', sql.VarChar(200), body.customer_name); }
    if (body.asset_id !== undefined) { fields.push('asset_id = @asset_id'); request.input('asset_id', sql.VarChar(50), body.asset_id); }
    if (body.vehicle_regno !== undefined) { fields.push('vehicle_regno = @vehicle_regno'); request.input('vehicle_regno', sql.VarChar(50), body.vehicle_regno); }
    if (body.valid_until !== undefined) { fields.push('valid_until = @valid_until'); request.input('valid_until', sql.Date, body.valid_until); }
    if (body.notes !== undefined) { fields.push('notes = @notes'); request.input('notes', sql.NVarChar(sql.MAX), body.notes); }
    if (body.pitstop_ref !== undefined) { fields.push('pitstop_ref = @pitstop_ref'); request.input('pitstop_ref', sql.VarChar(50), body.pitstop_ref); }

    // Recalculate totals if items provided
    if (body.items && Array.isArray(body.items)) {
      const items: Array<{ quantity: number; unit_price: number }> = body.items;
      const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
      const taxAmount = Math.round(subtotal * 0.09 * 100) / 100;
      const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;

      fields.push('subtotal = @subtotal');
      fields.push('tax_amount = @tax_amount');
      fields.push('total_amount = @total_amount');
      request.input('subtotal', sql.Decimal(18, 2), subtotal);
      request.input('tax_amount', sql.Decimal(18, 2), taxAmount);
      request.input('total_amount', sql.Decimal(18, 2), totalAmount);
    }

    if (fields.length === 0 && !body.items) {
      return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
    }

    const transaction = pool.transaction();
    await transaction.begin();

    try {
      if (fields.length > 0) {
        fields.push('updated_at = GETDATE()');
        // Re-create request inside transaction with same params
        const updateReq = transaction.request().input('id', sql.Int, numId);
        if (body.wo_num !== undefined) updateReq.input('wo_num', sql.VarChar(50), body.wo_num);
        if (body.customer_code !== undefined) updateReq.input('customer_code', sql.VarChar(50), body.customer_code);
        if (body.customer_name !== undefined) updateReq.input('customer_name', sql.VarChar(200), body.customer_name);
        if (body.asset_id !== undefined) updateReq.input('asset_id', sql.VarChar(50), body.asset_id);
        if (body.vehicle_regno !== undefined) updateReq.input('vehicle_regno', sql.VarChar(50), body.vehicle_regno);
        if (body.valid_until !== undefined) updateReq.input('valid_until', sql.Date, body.valid_until);
        if (body.notes !== undefined) updateReq.input('notes', sql.NVarChar(sql.MAX), body.notes);
        if (body.pitstop_ref !== undefined) updateReq.input('pitstop_ref', sql.VarChar(50), body.pitstop_ref);
        if (body.items && Array.isArray(body.items)) {
          const items: Array<{ quantity: number; unit_price: number }> = body.items;
          const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
          const taxAmount = Math.round(subtotal * 0.09 * 100) / 100;
          const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
          updateReq.input('subtotal', sql.Decimal(18, 2), subtotal);
          updateReq.input('tax_amount', sql.Decimal(18, 2), taxAmount);
          updateReq.input('total_amount', sql.Decimal(18, 2), totalAmount);
        }

        await updateReq.query(`UPDATE quotations SET ${fields.join(', ')} WHERE id = @id`);
      }

      // Replace items if provided
      if (body.items && Array.isArray(body.items)) {
        await transaction.request()
          .input('quotation_id', sql.Int, numId)
          .query('DELETE FROM quotation_items WHERE quotation_id = @quotation_id');

        const items: Array<{
          item_type: string;
          description: string;
          quantity: number;
          unit_price: number;
          sort_order?: number;
        }> = body.items;

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const itemReq = transaction.request();
          itemReq
            .input('quotation_id', sql.Int, numId)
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
      }

      await transaction.commit();

      let amountSummary = '';
      if (body.items && Array.isArray(body.items)) {
        const items: Array<{ quantity: number; unit_price: number }> = body.items;
        const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
        const taxAmount = Math.round(subtotal * 0.09 * 100) / 100;
        const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
        amountSummary = ` — SGD ${totalAmount.toFixed(2)}`;
      }
      logActionAudit(user, {
        action: 'UPDATE', module: 'quotations', recordTable: 'quotations', recordId: String(numId),
        summary: `Updated quotation ${numId}${body.vehicle_regno ? ` (${body.vehicle_regno})` : ''}${amountSummary}`,
      }).catch((e) => console.error('[quotations PUT] audit failed:', e));

      return NextResponse.json({ message: 'Quotation updated' });
    } catch (txError) {
      await transaction.rollback();
      throw txError;
    }
  } catch (error: unknown) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Quotation PUT error:', error);
    return NextResponse.json({ error: 'Failed to update quotation' }, { status: 500 });
  }
}
