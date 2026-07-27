import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';

/** Default Workshop options — seeded once when fc_workshops is created.
 *  Source: operations' Workshop.xlsx master list (2026-07). */
const DEFAULT_WORKSHOPS = [
  'AUTOVALUE SERVICES PTE LTD',
  'BORNEO MOTOR (LENG KEE)',
  'BORNEO MOTOR (PANDAN)',
  'BORNEO MOTOR (UBI)',
  'BORNEO MOTORS',
  'BYD- VANTAGE AUTOMOTIVE CENTRE',
  'CAR KEY DEPOT PTE LTD',
  'CITY AUTO PTE LTD',
  'CITY TYRE AUTO (AMK)',
  'CITY TYRE AUTO (HVL)',
  'CITY TYRE AUTO (JURONG)',
  'CITY TYRE AUTO (KB)',
  'CITY TYRE AUTO (SM)',
  'CITY TYRE AUTO (TG)',
  'CITY TYRE AUTO (WDL)',
  'CITY TYRE MOBILE SERVICE TEAM',
  'CLEANMAX CAR WASH LLP',
  'CYCLE & CARRIAGE INDUSTRIES PTE LTD',
  'CYCLE & CARRIAGE (ALEXANDRA)',
  'CYCLE & CARRIAGE (PANDAN)',
  'CYCLE & CARRIAGE (UBI)',
  'CYCLE & CARRIAGE MERCEDES (ALEXANDRA)',
  'CYCLE & CARRIAGE MERCEDES (PANDAN)',
  'CYCLE & CARRIAGE MERCEDES (UBI)',
  'DING SHEN TYRE AND BATTERY PTE LTD',
  'DIPLOMAT PARTS PTE LTD (PANDAN)',
  'DIPLOMAT PARTS PTE LTD (SIN MING)',
  'DIPLOMAT PARTS PTE LTD (UBI)',
  'ENG BEE RECOVERY PTE LTD',
  'ESTEEM PERFORMANCE PTE LTD (CDG)',
  'ESTEEM PERFORMANCE PTE LTD (SM)',
  'EUROKARS',
  'EUROKARS CENTRE (LENG KEE)',
  'EUROKARS (UBI)',
  'EUROKARS (TANJONG PENJURU)',
  'EUROKARS (MINI HABITAT)',
  'EVERBEAUTY',
  'GLAZITY AUTO PTE LTD',
  'GMA AUTOMOTIVE SERVICES',
  'GOLDBELL CAR RENTAL PTE LTD',
  'HIAP HENG CO PTE LTD',
  'INDECO ENGINEERS (PTE) LTD (CHANGI)',
  'INDECO ENGINEERS (PTE) LTD (DEFU)',
  'INNOVASIA TECHNOLOGY PTE LTD',
  'JE GRAPHICS PTE LTD',
  'KAH MOTOR (ALEXANDRA)',
  'KAH MOTOR (UBI)',
  'KAH MOTORS',
  'KK AUTO LEATHER PTE LTD',
  'KOMOCO MOTORS PTE LTD',
  'LEONG SENG MOTOR PTE LTD',
  'LINK AUTO ACCESSORIES PTE LTD',
  'MOTOR IMAGE ENTERPRISE',
  'MOTOR IMAGE ENTERPRISE (LENG KEE)',
  'MOTOR IMAGE ENTERPRISE (TOA PAYOH)',
  'MOTORVIVA PTE LTD (CHANGI)',
  'MOTORVIVA PTE LTD (TUAS)',
  'NEWTON AUTO KEYS',
  'NG WAH HONG ENGINEERING PTE LTD',
  'NG WAH HONG ENTERPRISES PTE LTD',
  'NV GRAPHICS',
  'OVERDRIVE IOT PTE LTD',
  'PERFORMANCE MOTORS LTD',
  '303 PERFORMANCE MOTORS MAIN SHOWROOM (ALEXANDRA)',
  '315 PERFORMANCE MOTORS (ALEXANDRA)',
  'PERFORMANCE MOTORS (KAMPONG ARANG)',
  'PREMIUM AUTOMOBILES (ALEXANDRA)',
  'PREMIUM AUTOMOBILES (UBI)',
  'R AND S AUTO SOLUTIONS PTE LTD',
  'REGENT MOTORS',
  'SKODA (LENG KEE)',
  'STAMFORD TYRES (CHANGI)',
  'STAMFORD TYRES (HAVELOCK)',
  'STAMFORD TYRES (JURONG)',
  'STAMFORD TYRES (TUAS)',
  'SUPER LIGHT TRADING PTE LTD',
  'TAN CHONG MOTOR',
  'TAN CHONG MOTOR (BUKIT TIMAH)',
  'TAN CHONG MOTOR (NISSAN)',
  'TAN CHONG MOTOR (TOA PAYOH)',
  'TAN CHONG MOTOR (UBI)',
  'TESLA MOTORS SINGAPORE PTE LTD',
  'TOMIKA LLP',
  'TOW ME SG PTE. LTD',
  'TYE SOON LIMITED',
  'TYRE WAREHOUSE',
  'VICOM (BUKIT BATOK)',
  'VICOM (CHANGI)',
  'VICOM (KAKI BUKIT)',
  'VICOM (SIN MING)',
  'VICOM (YISHUN)',
  'VOLKSWAGEN GROUP (ALEXANDRA)',
  'VOLKSWAGEN SINGAPORE',
  'WEARNES AUTOMOTIVE (ALEXANDRA)',
  'WEARNES AUTOMOTIVE (LENG KEE)',
  'WONG FONG ENGINEERING',
];

let tableEnsured = false;
async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_workshops' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_workshops (
        id INT IDENTITY(1,1) PRIMARY KEY,
        label NVARCHAR(150) NOT NULL UNIQUE,
        status NVARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
        sort_order INT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
  `);
  // Tables created before the status column existed: add it in place.
  await pool.request().query(`
    IF COL_LENGTH('fc_workshops', 'status') IS NULL
    BEGIN
      ALTER TABLE fc_workshops ADD status NVARCHAR(10) NOT NULL DEFAULT 'ACTIVE';
    END
  `);
  // Seed defaults only while the table is empty — admin edits stay untouched.
  const count = await pool.request().query('SELECT COUNT(*) AS cnt FROM fc_workshops');
  if (Number(count.recordset[0]?.cnt ?? 0) === 0) {
    for (let i = 0; i < DEFAULT_WORKSHOPS.length; i++) {
      await pool.request()
        .input('label', sql.NVarChar(150), DEFAULT_WORKSHOPS[i])
        .input('order', sql.Int, i + 1)
        .query('INSERT INTO fc_workshops (label, sort_order) VALUES (@label, @order)');
    }
  }
  tableEnsured = true;
}

/** GET — workshop options, in admin-defined order. Any authenticated user
 *  (the Add/Edit Job forms need it for autosuggest). `?active=1` returns only
 *  ACTIVE rows (the form suggestion lists); default returns all with status
 *  (the Settings admin list). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    await ensureTable();
    const activeOnly = new URL(request.url).searchParams.get('active') === '1';
    const pool = await getReadPool();
    const result = await pool.request().query(
      `SELECT id, label, status FROM fc_workshops ${activeOnly ? "WHERE status = 'ACTIVE'" : ''} ORDER BY sort_order, label`,
    );

    return NextResponse.json({
      success: true,
      data: result.recordset.map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        label: String(r.label),
        status: String(r.status ?? 'ACTIVE'),
      })),
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const createSchema = z.object({
  label: z.string().trim().min(2, 'Workshop name too short').max(150, 'Workshop name too long'),
});

/** POST — add a workshop (appends to the end of the list). Admin only. */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const label = parsed.data.label;

    await ensureTable();
    const pool = await getPool();
    const dup = await pool.request()
      .input('label', sql.NVarChar(150), label)
      .query('SELECT 1 FROM fc_workshops WHERE label = @label');
    if (dup.recordset.length > 0) {
      return NextResponse.json({ success: false, error: 'Workshop already exists' }, { status: 409 });
    }

    await pool.request()
      .input('label', sql.NVarChar(150), label)
      .query('INSERT INTO fc_workshops (label, sort_order) SELECT @label, ISNULL(MAX(sort_order), 0) + 1 FROM fc_workshops');

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
