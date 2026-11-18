import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { LIMOUSINE_JOB_CONTACT_TYPES, normalizeJobContactName } from '@/lib/limousineJobContacts';
import { requireModuleCreate } from '@/server/accessControl';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { logActionAudit } from '@/server/audit';

type RouteContext = { params: Promise<{ accountId: string }> };
const accountIdSchema = z.string().uuid();
const contactTypeSchema = z.enum(LIMOUSINE_JOB_CONTACT_TYPES);

function missingTableResponse() {
  return NextResponse.json({
    success: false,
    error: 'Saved job contacts are not set up yet — run scripts/add-limousine-job-contacts-table.ts',
  }, { status: 503 });
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { accountId } = await params;
    if (!accountIdSchema.safeParse(accountId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account id' }, { status: 400 });
    }

    const type = contactTypeSchema.safeParse(request.nextUrl.searchParams.get('type'));
    if (!type.success) {
      return NextResponse.json({ success: false, error: `type must be one of ${LIMOUSINE_JOB_CONTACT_TYPES.join(', ')}` }, { status: 400 });
    }
    const query = request.nextUrl.searchParams.get('q')?.trim().replace(/\s+/g, ' ').slice(0, 200) ?? '';
    if (query.length === 1) return NextResponse.json({ success: true, data: [] });

    const pool = await getReadPool();
    const result = query.length >= 2
      ? await pool.request()
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('contact_type', sql.NVarChar(20), type.data)
        .input('prefix', sql.NVarChar(401), `${query.replace(/[\\%_[\]]/g, '\\$&')}%`)
        .query(`
          SELECT TOP (10) id, contact_type AS contactType, full_name AS fullName, phone, email
          FROM dbo.fc_limousine_job_contacts
          WHERE account_id = @account_id
            AND contact_type = @contact_type
            AND (full_name LIKE @prefix ESCAPE '\\' OR phone LIKE @prefix ESCAPE '\\' OR email LIKE @prefix ESCAPE '\\')
          ORDER BY full_name
        `)
      : await pool.request()
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('contact_type', sql.NVarChar(20), type.data)
        .query(`
          SELECT TOP (10) id, contact_type AS contactType, full_name AS fullName, phone, email
          FROM dbo.fc_limousine_job_contacts
          WHERE account_id = @account_id AND contact_type = @contact_type
          ORDER BY full_name
        `);

    const exactMatch = query.length >= 2
      ? await pool.request()
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('contact_type', sql.NVarChar(20), type.data)
        .input('normalized_name', sql.NVarChar(200), normalizeJobContactName(query))
        .query(`
          SELECT CAST(CASE WHEN EXISTS (
            SELECT 1
            FROM dbo.fc_limousine_job_contacts
            WHERE account_id = @account_id
              AND contact_type = @contact_type
              AND normalized_name = @normalized_name
          ) THEN 1 ELSE 0 END AS BIT) AS exactMatch
        `)
      : null;

    return NextResponse.json({
      success: true,
      data: result.recordset,
      ...(exactMatch ? { exactMatch: exactMatch.recordset[0]?.exactMatch === true } : {}),
    });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return missingTableResponse();
    console.error('[limousine job contacts GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to search saved contacts' }, { status: 500 });
  }
}

const createSchema = z.object({
  contactType: contactTypeSchema,
  fullName: z.string().trim().min(1, 'Name is required').max(200).regex(/^[^\r\n]+$/, 'Name must be one line')
    .transform((value) => value.replace(/\s+/g, ' ')),
  phone: z.string().trim().max(30).regex(/^[^\r\n]*$/, 'Phone must be one line').optional().default(''),
  email: z.string().trim().max(255).email('Enter a valid email address').or(z.literal('')).optional().default(''),
});

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleCreate(request, 'limousine', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId } = await params;
    if (!accountIdSchema.safeParse(accountId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account id' }, { status: 400 });
    }

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid contact' }, { status: 400 });
    }
    const { contactType, fullName, phone, email } = parsed.data;
    const normalizedName = normalizeJobContactName(fullName);
    const pool = await getPool();

    const account = await pool.request()
      .input('account_id', sql.UniqueIdentifier, accountId)
      .query('SELECT TOP (1) id FROM dbo.Limousine WHERE id = @account_id');
    if (!account.recordset.length) {
      return NextResponse.json({ success: false, error: 'Account not found' }, { status: 404 });
    }

    try {
      const inserted = await pool.request()
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('contact_type', sql.NVarChar(20), contactType)
        .input('full_name', sql.NVarChar(200), fullName)
        .input('normalized_name', sql.NVarChar(200), normalizedName)
        .input('phone', sql.NVarChar(30), phone || null)
        .input('email', sql.NVarChar(255), email || null)
        .input('created_by', sql.Int, user.userId)
        .query(`
          INSERT INTO dbo.fc_limousine_job_contacts
            (account_id, contact_type, full_name, normalized_name, phone, email, created_by)
          OUTPUT INSERTED.id, INSERTED.contact_type AS contactType, INSERTED.full_name AS fullName,
                 INSERTED.phone, INSERTED.email
          VALUES (@account_id, @contact_type, @full_name, @normalized_name, @phone, @email, @created_by)
        `);
      const contact = inserted.recordset[0];

      logActionAudit(user, {
        action: 'CREATE', module: 'limousine', recordTable: 'fc_limousine_job_contacts', recordId: String(contact.id),
        summary: `Saved ${contactType === 'BOOKED_BY' ? 'Booked By' : 'Passenger'} contact "${fullName}" for limousine account ${accountId}`,
      }).catch((error) => console.error('[limousine job contacts POST] audit failed:', error));

      return NextResponse.json({ success: true, data: contact }, { status: 201 });
    } catch (error) {
      const number = (error as { number?: number }).number;
      if (number !== 2601 && number !== 2627) throw error;

      const existing = await pool.request()
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('contact_type', sql.NVarChar(20), contactType)
        .input('normalized_name', sql.NVarChar(200), normalizedName)
        .query(`
          SELECT TOP (1) id, contact_type AS contactType, full_name AS fullName, phone, email
          FROM dbo.fc_limousine_job_contacts
          WHERE account_id = @account_id AND contact_type = @contact_type AND normalized_name = @normalized_name
        `);
      if (!existing.recordset.length) throw error;
      return NextResponse.json({ success: true, data: existing.recordset[0] });
    }
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return missingTableResponse();
    console.error('[limousine job contacts POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to save contact' }, { status: 500 });
  }
}
