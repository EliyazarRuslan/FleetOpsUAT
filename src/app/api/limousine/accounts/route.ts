import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { isMissingTable } from '@/server/limousineOptions';
import { listAccountMxCustomers } from '@/server/limoInvoice/store';

interface AccountContact {
  prefix: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
}

interface AccountRow {
  id: string;
  account_code: string | null;
  prefix: string;
  first_name: string;
  last_name: string;
  company_name: string;
  address: string;
  postal_code: string;
  country: string;
  office_phone: string;
  cellular_phone: string;
  account_email: string;
  billing_term: number;
  created_at: string;
}

/** account id → Maximo customer number; empty until scripts/add-limousine-mx-invoices.ts has run. */
async function mxCustomersByAccount(pool: Awaited<ReturnType<typeof getReadPool>>): Promise<Map<string, string>> {
  try {
    return await listAccountMxCustomers(pool);
  } catch (error) {
    if (isMissingTable(error)) return new Map();
    throw error;
  }
}

async function withContacts(pool: Awaited<ReturnType<typeof getReadPool>>, accounts: AccountRow[]) {
  if (!accounts.length) return [];

  const extraContacts: { account_id: string; prefix: string; first_name: string; last_name: string; personal_email: string | null; personal_phone: string | null }[] = [];
  for (let start = 0; start < accounts.length; start += 1000) {
    const request = pool.request();
    const accountParams = accounts.slice(start, start + 1000).map((account, index) => {
      const name = `accountId${index}`;
      request.input(name, sql.UniqueIdentifier, account.id);
      return `@${name}`;
    });
    const result = await request.query<{ account_id: string; prefix: string; first_name: string; last_name: string; personal_email: string | null; personal_phone: string | null }>(`
      SELECT account_id, prefix, first_name, last_name, personal_email, personal_phone
      FROM dbo.LimousinePIC
      WHERE account_id IN (${accountParams.join(', ')})
      ORDER BY account_id, display_order, id
    `);
    extraContacts.push(...result.recordset);
  }

  const contactsByAccount = new Map<string, AccountContact[]>();
  for (const account of accounts) {
    contactsByAccount.set(account.id.toLowerCase(), [{
      prefix: account.prefix,
      first_name: account.first_name,
      last_name: account.last_name,
      email: account.account_email,
      phone: account.cellular_phone,
    }]);
  }
  for (const contact of extraContacts) {
    contactsByAccount.get(contact.account_id.toLowerCase())?.push({
      prefix: contact.prefix,
      first_name: contact.first_name,
      last_name: contact.last_name,
      email: contact.personal_email ?? '',
      phone: contact.personal_phone ?? '',
    });
  }

  return accounts.map((account) => {
    const contacts = contactsByAccount.get(account.id.toLowerCase()) ?? [];
    return {
      ...account,
      account_code: account.account_code,
      email: account.account_email,
      phone: account.cellular_phone || account.office_phone,
      street: account.address,
      zip: account.postal_code,
      contacts,
      persons_in_charge: contacts,
    };
  });
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const query = request.nextUrl.searchParams.get('q')?.trim().slice(0, 200) ?? '';
    const withMasterRates = request.nextUrl.searchParams.get('withMasterRates') === 'true';
    const masterRateFilter = withMasterRates
      ? `AND EXISTS (
          SELECT 1 FROM dbo.fc_limousine_account_master_rates AS master_rate
          WHERE master_rate.account_id = account.id
        )`
      : '';
    const result = query.length >= 2
      ? await pool.request()
        .input('q', sql.NVarChar(210), `%${query}%`)
        .query<AccountRow>(`
          SELECT id, account_code, prefix, first_name, last_name, company_name, address,
                 postal_code, country, office_phone, cellular_phone, account_email, billing_term, created_at
          FROM dbo.Limousine AS account
          WHERE (
              account.account_code LIKE @q
              OR account.account_email LIKE @q
              OR account.cellular_phone LIKE @q
              OR account.office_phone LIKE @q
              OR account.address LIKE @q
              OR account.postal_code LIKE @q
              OR account.company_name LIKE @q
              OR CONCAT(account.first_name, ' ', account.last_name) LIKE @q
              OR EXISTS (
                SELECT 1
                FROM dbo.LimousinePIC AS pic
                WHERE pic.account_id = account.id
                  AND (
                    CONCAT(pic.first_name, ' ', pic.last_name) LIKE @q
                    OR pic.personal_email LIKE @q
                    OR pic.personal_phone LIKE @q
                  )
              )
            )
            ${masterRateFilter}
          ORDER BY account.account_code, account.company_name
        `)
      : await pool.request()
        .query<AccountRow>(`
          SELECT id, account_code, prefix, first_name, last_name, company_name, address,
                 postal_code, country, office_phone, cellular_phone, account_email, billing_term, created_at
          FROM dbo.Limousine AS account
          WHERE 1 = 1 ${masterRateFilter}
          ORDER BY created_at DESC
        `);

    const [accounts, mxCustomers] = await Promise.all([withContacts(pool, result.recordset), mxCustomersByAccount(pool)]);
    return NextResponse.json({
      success: true,
      data: accounts.map((account) => ({ ...account, mx_customer: mxCustomers.get(account.id.toLowerCase()) ?? null })),
    });
  } catch (error) {
    console.error('[limousine accounts GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load limousine accounts' }, { status: 500 });
  }
}
