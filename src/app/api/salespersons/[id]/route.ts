import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';

/**
 * Per-salesperson endpoints.
 *
 * PATCH  — rename and/or toggle active. On rename, the new name is propagated
 *          to `fc_fleet_listing.salesperson` inside a single transaction so
 *          the master list never drifts from the operational data.
 * DELETE — soft-delete (sets active = 0).
 *
 * Both routes are super_admin only.
 */

const patchSchema = z
  .object({
    name: z.string().min(1).max(100).optional(),
    active: z.boolean().optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.active !== undefined,
    { message: 'At least one of name or active must be provided' },
  );

interface SalespersonRow {
  id: number;
  name: string;
  active: boolean | number;
  created_at: Date;
  updated_at: Date;
}

function toDto(row: SalespersonRow) {
  return {
    id: row.id,
    name: row.name,
    active: Boolean(row.active),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const salespersonId = parseInt(id, 10);
    if (isNaN(salespersonId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid id' },
        { status: 400 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 },
      );
    }

    const normalizedName = parsed.data.name
      ? parsed.data.name.trim().toUpperCase()
      : undefined;
    if (normalizedName !== undefined && normalizedName.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Name cannot be empty' },
        { status: 400 },
      );
    }

    const pool = await getPool();

    // Load the existing row first so we can 404 cleanly + check rename-to-same.
    const currentResult = await pool
      .request()
      .input('id', sql.Int, salespersonId)
      .query<SalespersonRow>(
        `SELECT id, name, active, created_at, updated_at
         FROM fc_salespersons
         WHERE id = @id`,
      );
    if (currentResult.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Salesperson not found' },
        { status: 404 },
      );
    }
    const current = currentResult.recordset[0];

    // If a rename is requested, verify the target name isn't already taken.
    if (normalizedName !== undefined && normalizedName !== current.name) {
      const dup = await pool
        .request()
        .input('name', sql.VarChar(100), normalizedName)
        .input('id', sql.Int, salespersonId)
        .query<{ id: number }>(
          `SELECT id FROM fc_salespersons WHERE name = @name AND id <> @id`,
        );
      if (dup.recordset.length > 0) {
        return NextResponse.json(
          { success: false, error: 'Salesperson with this name already exists' },
          { status: 409 },
        );
      }
    }

    // Wrap rename cascade + master update in a transaction so the two rows
    // never disagree. If the rename target equals the current name we skip
    // the cascade UPDATE so we don't record a spurious "rows updated" count.
    const transaction = pool.transaction();
    await transaction.begin();

    let rowsAffected = 0;
    let updated: SalespersonRow;
    try {
      // Cascade rename across every table Agent 1 identified as storing
      // salesperson values. Column names differ per table:
      //   fc_fleet_listing.salesman
      //   fc_agreements.salesman
      //   fc_customers.salesman
      //   fc_cce_assignments.sales
      // All run in one transaction so master + children can't diverge.
      if (normalizedName !== undefined && normalizedName !== current.name) {
        const cascades: Array<{ table: string; col: string }> = [
          { table: 'fc_fleet_listing', col: 'salesman' },
          { table: 'fc_agreements', col: 'salesman' },
          { table: 'fc_customers', col: 'salesman' },
          { table: 'fc_cce_assignments', col: 'sales' },
        ];
        for (const c of cascades) {
          // Sequential: cascade updates run inside one transaction so master + children
          // can't diverge. mssql transactions require serial queries per connection.
          // react-doctor-disable-next-line react-doctor/async-await-in-loop
          const res = await transaction
            .request()
            .input('oldName', sql.VarChar(100), current.name)
            .input('newName', sql.VarChar(100), normalizedName)
            .query(
              `UPDATE ${c.table}
               SET ${c.col} = @newName
               WHERE ${c.col} = @oldName`,
            );
          rowsAffected += res.rowsAffected?.[0] ?? 0;
        }
      }

      // Build the master UPDATE dynamically so callers can supply one or both
      // fields. `updated_at` is always bumped on any successful PATCH.
      const setFragments: string[] = ['updated_at = SYSUTCDATETIME()'];
      const masterReq = transaction.request().input('id', sql.Int, salespersonId);
      if (normalizedName !== undefined) {
        setFragments.push('name = @name');
        masterReq.input('name', sql.VarChar(100), normalizedName);
      }
      if (parsed.data.active !== undefined) {
        setFragments.push('active = @active');
        masterReq.input('active', sql.Bit, parsed.data.active ? 1 : 0);
      }

      const updateSql = `
        UPDATE fc_salespersons
        SET ${setFragments.join(', ')}
        OUTPUT INSERTED.id, INSERTED.name, INSERTED.active,
               INSERTED.created_at, INSERTED.updated_at
        WHERE id = @id
      `;
      const updateResult = await masterReq.query<SalespersonRow>(updateSql);
      updated = updateResult.recordset[0];

      await transaction.commit();
    } catch (txError) {
      await transaction.rollback();
      throw txError;
    }

    return NextResponse.json({
      success: true,
      data: toDto(updated),
      rowsAffected,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error('[salespersons PATCH]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update salesperson' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const { id } = await params;
    const salespersonId = parseInt(id, 10);
    if (isNaN(salespersonId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid id' },
        { status: 400 },
      );
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.Int, salespersonId)
      .query(
        `UPDATE fc_salespersons
         SET active = 0, updated_at = SYSUTCDATETIME()
         WHERE id = @id`,
      );

    const affected = result.rowsAffected?.[0] ?? 0;
    if (affected === 0) {
      return NextResponse.json(
        { success: false, error: 'Salesperson not found' },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    console.error('[salespersons DELETE]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete salesperson' },
      { status: 500 },
    );
  }
}
