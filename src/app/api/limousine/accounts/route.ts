import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { requireModuleCreate } from '@/server/accessControl';

const PREFIXES = ['Ms.', 'Mr.', 'Mrs.', 'Dr.'] as const;
const FUZZY_THRESHOLD = 0.8;

function companyTokens(value: string): string[] {
  return [...new Set(value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean))];
}

function companySimilarity(input: string, existing: string): number {
  const inputTokens = companyTokens(input);
  const existingTokens = companyTokens(existing);
  if (!inputTokens.length || !existingTokens.length) return 0;
  const existingSet = new Set(existingTokens);
  const overlap = inputTokens.filter((token) => existingSet.has(token)).length;
  const tokenCoverage = overlap / Math.min(inputTokens.length, existingTokens.length);
  const normalizedInput = inputTokens.join('');
  const normalizedExisting = existingTokens.join('');
  const contains = normalizedExisting.includes(normalizedInput) || normalizedInput.includes(normalizedExisting);
  return contains ? Math.max(tokenCoverage, 0.8) : tokenCoverage;
}

const accountSchema = z.object({
  prefix: z.enum(PREFIXES),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  companyName: z.string().trim().min(1).max(200),
  address: z.string().trim().min(1).max(500),
  postalCode: z.string().trim().min(1).max(30),
  country: z.string().trim().min(1).max(100),
  officePhone: z.string().regex(/^\+?[0-9]{7,20}$/, 'Office phone must contain 7 to 20 digits'),
  cellularPhone: z.string().regex(/^\+?[0-9]{7,20}$/, 'Cellular phone must contain 7 to 20 digits'),
  accountEmail: z.email().max(255),
  billingTerm: z.coerce.number().int().min(0).max(3650),
});

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    // New Job customer lookup — contact name or company, substring match.
    const customerQuery = request.nextUrl.searchParams.get('q')?.trim().slice(0, 200) || '';
    if (customerQuery.length >= 2) {
      const result = await pool.request()
        .input('q', sql.NVarChar(210), `%${customerQuery}%`)
        .query(`SELECT TOP 10 id, prefix, first_name, last_name, company_name, account_email
                FROM dbo.Limousine
                WHERE LOWER(CONCAT(first_name, ' ', last_name)) LIKE LOWER(@q)
                   OR LOWER(company_name) LIKE LOWER(@q)
                ORDER BY company_name, first_name, last_name`);
      return NextResponse.json({ success: true, data: result.recordset });
    }
    const companyName = request.nextUrl.searchParams.get('companyName')?.trim() || '';
    if (companyName.length >= 3) {
      const searchTokens = companyTokens(companyName).slice(0, 3);
      const result = await pool.request()
        .input('companyName', sql.NVarChar(200), `%${searchTokens[0]}%`)
        .query(`SELECT TOP 20 id, prefix, first_name, last_name, company_name, account_email, country
                FROM dbo.Limousine
                WHERE LOWER(company_name) LIKE LOWER(@companyName)
                ORDER BY company_name`);
      const matches = result.recordset
        .map((account) => ({ ...account, similarity: companySimilarity(companyName, account.company_name) }))
        .filter((account) => account.similarity >= FUZZY_THRESHOLD)
        .sort((a, b) => b.similarity - a.similarity);
      return NextResponse.json({ success: true, data: matches });
    }
    const result = await pool.request().query(`
      SELECT id, prefix, first_name, last_name, company_name, address, postal_code,
             country, office_phone, cellular_phone, account_email, billing_term,
             created_at
      FROM dbo.Limousine
      ORDER BY created_at DESC
    `);
    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    console.error('[limousine accounts GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load limousine accounts' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'limousine', {
      legacyRoles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer'],
    });
    const body = await request.json().catch(() => null);
    const parsed = accountSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid account' }, { status: 400 });

    const account = parsed.data;
    const pool = await getPool();
    const result = await pool.request()
      .input('prefix', sql.NVarChar(10), account.prefix)
      .input('first_name', sql.NVarChar(100), account.firstName)
      .input('last_name', sql.NVarChar(100), account.lastName)
      .input('company_name', sql.NVarChar(200), account.companyName)
      .input('address', sql.NVarChar(500), account.address)
      .input('postal_code', sql.NVarChar(30), account.postalCode)
      .input('country', sql.NVarChar(100), account.country)
      .input('office_phone', sql.NVarChar(30), account.officePhone)
      .input('cellular_phone', sql.NVarChar(30), account.cellularPhone)
      .input('account_email', sql.NVarChar(255), account.accountEmail)
      .input('billing_term', sql.Int, account.billingTerm)
      .input('created_by', sql.Int, user.userId)
      .query(`
        INSERT INTO dbo.Limousine
          (prefix, first_name, last_name, company_name, address, postal_code, country,
           office_phone, cellular_phone, account_email, billing_term, created_by)
        OUTPUT INSERTED.id
        VALUES
          (@prefix, @first_name, @last_name, @company_name, @address, @postal_code, @country,
           @office_phone, @cellular_phone, @account_email, @billing_term, @created_by)
      `);

    return NextResponse.json({ success: true, data: { id: result.recordset[0]?.id } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[limousine accounts POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to create limousine account' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    await requireModuleCreate(request, 'limousine', {
      legacyRoles: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer'],
    });
    const body = await request.json().catch(() => null);
    const parsedBody = z.object({ id: z.string().uuid() }).merge(accountSchema).safeParse(body);
    if (!parsedBody.success) return NextResponse.json({ success: false, error: parsedBody.error.issues[0]?.message || 'Invalid account' }, { status: 400 });

    const { id, ...account } = parsedBody.data;
    const pool = await getPool();
    await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('prefix', sql.NVarChar(10), account.prefix)
      .input('first_name', sql.NVarChar(100), account.firstName)
      .input('last_name', sql.NVarChar(100), account.lastName)
      .input('company_name', sql.NVarChar(200), account.companyName)
      .input('address', sql.NVarChar(500), account.address)
      .input('postal_code', sql.NVarChar(30), account.postalCode)
      .input('country', sql.NVarChar(100), account.country)
      .input('office_phone', sql.NVarChar(30), account.officePhone)
      .input('cellular_phone', sql.NVarChar(30), account.cellularPhone)
      .input('account_email', sql.NVarChar(255), account.accountEmail)
      .input('billing_term', sql.Int, account.billingTerm)
      .query(`
        UPDATE dbo.Limousine
        SET prefix = @prefix, first_name = @first_name, last_name = @last_name,
            company_name = @company_name, address = @address, postal_code = @postal_code,
            country = @country, office_phone = @office_phone, cellular_phone = @cellular_phone,
            account_email = @account_email, billing_term = @billing_term, updated_at = GETDATE()
        WHERE id = @id
      `);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[limousine accounts PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to update limousine account' }, { status: 500 });
  }
}
