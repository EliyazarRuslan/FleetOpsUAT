import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import type { Role } from '@/types/auth';

/**
 * Vendor master data (Module H) — unified WORKSHOP | TOW | WASH | ONSITE.
 *
 *   GET  /api/vendors?type=WORKSHOP&active=all&q=  — list (any authenticated staff)
 *   POST /api/vendors                              — create (super_admin / branch_manager)
 */

const VENDOR_TYPES = ['WORKSHOP', 'TOW', 'WASH', 'ONSITE'] as const;
const WRITE_ROLES: Role[] = ['super_admin', 'branch_manager'];

function newId(): string {
  return `vnd_${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

const createSchema = z.object({
  vendorType: z.enum(VENDOR_TYPES),
  name: z.string().trim().min(1).max(255),
  contactPerson: z.string().trim().max(255).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().email().max(255).optional().or(z.literal('')),
  address: z.string().trim().max(500).optional(),
  services: z.string().trim().max(500).optional(),
  active: z.boolean().optional(),
});

interface VendorRow {
  id: string;
  vendor_type: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  services: string | null;
  active: boolean;
  created_at: Date;
  updated_at: Date;
}

function mapRow(r: VendorRow) {
  return {
    id: r.id,
    vendorType: r.vendor_type,
    name: r.name,
    contactPerson: r.contact_person,
    phone: r.phone,
    email: r.email,
    address: r.address,
    services: r.services,
    active: r.active,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type')?.trim().toUpperCase();
    const activeParam = searchParams.get('active');
    const q = searchParams.get('q')?.trim() ?? '';
    const filterActive = activeParam === 'all' ? null : activeParam === 'false' ? false : true;

    const pool = await getReadPool();
    const req = pool.request();
    const where: string[] = [];
    if (type && (VENDOR_TYPES as readonly string[]).includes(type)) {
      req.input('type', sql.NVarChar(20), type);
      where.push('vendor_type = @type');
    }
    if (filterActive !== null) {
      req.input('active', sql.Bit, filterActive);
      where.push('active = @active');
    }
    if (q) {
      req.input('q', sql.NVarChar(255), q);
      where.push("name LIKE @q + '%'");
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const result = await req.query(`
      SELECT id, vendor_type, name, contact_person, phone, email, address, services, active, created_at, updated_at
      FROM fc_vendors
      ${whereSql}
      ORDER BY vendor_type ASC, name ASC
    `);
    return NextResponse.json({ success: true, data: result.recordset.map((r) => mapRow(r as VendorRow)) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vendors GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load vendors' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, WRITE_ROLES);

    const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' },
        { status: 422 },
      );
    }
    const d = parsed.data;
    const id = newId();

    const pool = await getPool();
    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('vendor_type', sql.NVarChar(20), d.vendorType)
      .input('name', sql.NVarChar(255), d.name)
      .input('contact_person', sql.NVarChar(255), d.contactPerson ?? null)
      .input('phone', sql.NVarChar(50), d.phone ?? null)
      .input('email', sql.NVarChar(255), d.email ? d.email : null)
      .input('address', sql.NVarChar(500), d.address ?? null)
      .input('services', sql.NVarChar(500), d.services ?? null)
      .input('active', sql.Bit, d.active ?? true)
      .query(`
        INSERT INTO fc_vendors
          (id, vendor_type, name, contact_person, phone, email, address, services, active)
        VALUES
          (@id, @vendor_type, @name, @contact_person, @phone, @email, @address, @services, @active)
      `);

    return NextResponse.json({ success: true, data: { id } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vendors POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create vendor' }, { status: 500 });
  }
}
