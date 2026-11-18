import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { normalizeJobContactName } from '@/lib/limousineJobContacts';
import { requireModuleCreate } from '@/server/accessControl';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { logActionAudit } from '@/server/audit';

type RouteContext = { params: Promise<{ accountId: string; contactId: string }> };
const idSchema = z.string().uuid();

const updateSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(200).regex(/^[^\r\n]+$/, 'Name must be one line')
    .transform((value) => value.replace(/\s+/g, ' ')),
  phone: z.string().trim().max(30).regex(/^[^\r\n]*$/, 'Phone must be one line').optional().default(''),
  email: z.string().trim().max(255).email('Enter a valid email address').or(z.literal('')).optional().default(''),
});

export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleCreate(request, 'limousine', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId, contactId } = await params;
    if (!idSchema.safeParse(accountId).success || !idSchema.safeParse(contactId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account or contact id' }, { status: 400 });
    }

    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid contact' }, { status: 400 });
    }
    const { fullName, phone, email } = parsed.data;
    const pool = await getPool();

    try {
      const result = await pool.request()
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('contact_id', sql.UniqueIdentifier, contactId)
        .input('full_name', sql.NVarChar(200), fullName)
        .input('normalized_name', sql.NVarChar(200), normalizeJobContactName(fullName))
        .input('phone', sql.NVarChar(30), phone || null)
        .input('email', sql.NVarChar(255), email || null)
        .query(`
          UPDATE dbo.fc_limousine_job_contacts
          SET full_name = @full_name,
              normalized_name = @normalized_name,
              phone = @phone,
              email = @email
          OUTPUT INSERTED.id, INSERTED.contact_type AS contactType, INSERTED.full_name AS fullName,
                 INSERTED.phone, INSERTED.email
          WHERE id = @contact_id AND account_id = @account_id
        `);
      const contact = result.recordset[0];
      if (!contact) return NextResponse.json({ success: false, error: 'Saved contact not found for this account' }, { status: 404 });

      logActionAudit(user, {
        action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_job_contacts', recordId: String(contact.id),
        summary: `Updated ${contact.contactType === 'BOOKED_BY' ? 'Booked By' : 'Passenger'} contact for limousine account ${accountId}`,
      }).catch((error) => console.error('[limousine job contacts PUT] audit failed:', error));

      return NextResponse.json({ success: true, data: contact });
    } catch (error) {
      const number = (error as { number?: number }).number;
      if (number === 2601 || number === 2627) {
        return NextResponse.json({ success: false, error: 'A contact with this name is already saved for this account' }, { status: 409 });
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) {
      return NextResponse.json({
        success: false,
        error: 'Saved job contacts are not set up yet — run scripts/add-limousine-job-contacts-table.ts',
      }, { status: 503 });
    }
    console.error('[limousine job contacts PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to update contact' }, { status: 500 });
  }
}
