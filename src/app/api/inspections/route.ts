import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { db } from '@/server/db';
import { z } from 'zod';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT i.id, i.vehicle_assetnum, i.vehicle_regno, i.inspection_type, i.status,
             i.inspection_date, i.mileage_reading, i.fuel_level,
             i.exterior_condition, i.interior_condition, i.functionality_check,
             i.tire_condition, i.safety_equipment, i.overall_notes,
             i.customer_acknowledged, i.created_at,
             u.full_name AS inspector_name
      FROM inspections i
      LEFT JOIN users u ON u.id = i.inspector_id
      ORDER BY i.inspection_date DESC
    `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load inspections' }, { status: 500 });
  }
}

const CONDITION = z.enum(['pass', 'fail']).nullable().optional();

const createSchema = z.object({
  vehicleNumber: z.string().min(1).max(50),
  inspectionType: z.enum(['pre_rental', 'post_rental', 'ad_hoc', 'periodic']),
  mileageReading: z.number().int().positive().optional(),
  fuelLevel: z.enum(['full', 'three_quarter', 'half', 'quarter', 'empty']).optional(),
  exteriorCondition: CONDITION,
  interiorCondition: CONDITION,
  functionalityCheck: CONDITION,
  tireCondition: CONDITION,
  safetyEquipment: CONDITION,
  cleanlinessInterior: z.number().int().min(1).max(5).optional(),
  cleanlinessExterior: z.number().int().min(1).max(5).optional(),
  overallNotes: z.string().max(2000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const d = parsed.data;
    const pool = await getPool();

    const result = await pool.request()
      .input('vehicle_assetnum', sql.VarChar(50), d.vehicleNumber)
      .input('vehicle_regno', sql.VarChar(50), d.vehicleNumber)
      .input('inspection_type', sql.VarChar(30), d.inspectionType)
      .input('status', sql.VarChar(20), 'submitted')
      .input('inspector_id', sql.Int, user.userId)
      .input('mileage_reading', sql.Int, d.mileageReading ?? null)
      .input('fuel_level', sql.VarChar(20), d.fuelLevel ?? null)
      .input('exterior_condition', sql.VarChar(10), d.exteriorCondition ?? null)
      .input('interior_condition', sql.VarChar(10), d.interiorCondition ?? null)
      .input('functionality_check', sql.VarChar(10), d.functionalityCheck ?? null)
      .input('tire_condition', sql.VarChar(10), d.tireCondition ?? null)
      .input('safety_equipment', sql.VarChar(10), d.safetyEquipment ?? null)
      .input('cleanliness_interior', sql.Int, d.cleanlinessInterior ?? null)
      .input('cleanliness_exterior', sql.Int, d.cleanlinessExterior ?? null)
      .input('overall_notes', sql.NVarChar, d.overallNotes ?? null)
      .input('customer_acknowledged', sql.Bit, 0)
      .query(`
        INSERT INTO inspections (vehicle_assetnum, vehicle_regno, inspection_type, status,
          inspector_id, inspection_date, mileage_reading, fuel_level,
          exterior_condition, interior_condition, functionality_check,
          tire_condition, safety_equipment, cleanliness_interior, cleanliness_exterior,
          overall_notes, customer_acknowledged, created_at, updated_at)
        VALUES (@vehicle_assetnum, @vehicle_regno, @inspection_type, @status,
          @inspector_id, GETDATE(), @mileage_reading, @fuel_level,
          @exterior_condition, @interior_condition, @functionality_check,
          @tire_condition, @safety_equipment, @cleanliness_interior, @cleanliness_exterior,
          @overall_notes, @customer_acknowledged, GETDATE(), GETDATE());
        SELECT SCOPE_IDENTITY() AS id;
      `);

    const newId = result.recordset[0]?.id;

    // Log vehicle event
    const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber: d.vehicleNumber } });
    if (vehicle) {
      const checks = [d.exteriorCondition, d.interiorCondition, d.functionalityCheck, d.tireCondition, d.safetyEquipment].filter(Boolean);
      const failCount = checks.filter((c) => c === 'fail').length;
      const summary = failCount > 0
        ? `${d.inspectionType} inspection: ${failCount} fail of ${checks.length} checks`
        : `${d.inspectionType} inspection: all ${checks.length} checks passed`;

      await db.vehicleEvent.create({
        data: {
          vehicleId: vehicle.id,
          actorUserId: user.userId,
          eventType: failCount > 0 ? 'INSPECTION_FAILED' : 'INSPECTION_PASSED',
          eventSummary: summary,
          eventPayload: JSON.stringify({
            inspectionId: newId,
            type: d.inspectionType,
            exterior: d.exteriorCondition,
            interior: d.interiorCondition,
            functionality: d.functionalityCheck,
            tyres: d.tireCondition,
            safety: d.safetyEquipment,
            mileage: d.mileageReading,
          }),
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: newId,
        vehicleNumber: d.vehicleNumber,
        hasFails: [d.exteriorCondition, d.interiorCondition, d.functionalityCheck, d.tireCondition, d.safetyEquipment].includes('fail'),
      },
    }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create inspection' }, { status: 500 });
  }
}
