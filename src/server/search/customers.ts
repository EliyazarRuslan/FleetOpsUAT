// Global search — customers (fc_customers) by code or name. The projection is
// name, code and agreement count only: phone, company_phone, email, address,
// the agreements text and salesman never leave the database here, even though
// /api/customers returns some of them — the dropdown is on every page.
import { getReadPool, sql } from '@/lib/db';
import { SEARCH_CONTAINS_MIN_CHARS, type SearchHit } from '@/lib/search/constants';
import {
  bindExclusions, chips, CUSTOMER_MATCH, likePatterns, matchOf, textParamType, type SearchRequest,
} from './rank';
import type { EntityResult } from './types';

interface CustomerRow {
  customer_code: string | null;
  customer_name: string | null;
  agreement_count: number | null;
  match_rank: number;
}

type Pool = { request(): SearchRequest };

/** Rows with a null/blank code cannot be deep-linked, so they never qualify. */
const HAS_CODE = `c.customer_code IS NOT NULL AND c.customer_code <> ''`;

function phaseA(pool: Pool, code: string, name: string, take: number) {
  const pc = likePatterns(code);
  const pn = likePatterns(name);
  return pool.request()
    .input('take', sql.Int, take)
    .input('codeExact', textParamType(pc.exact), pc.exact)
    .input('codePrefix', textParamType(pc.prefix), pc.prefix)
    .input('nameExact', textParamType(pn.exact), pn.exact)
    .input('namePrefix', textParamType(pn.prefix), pn.prefix)
    .query<CustomerRow>(`
      SELECT TOP (@take) c.customer_code, c.customer_name, c.agreement_count,
        CASE WHEN c.customer_code = @codeExact THEN 0
             WHEN c.customer_name = @nameExact THEN 1
             WHEN c.customer_code LIKE @codePrefix THEN 2
             ELSE 3 END AS match_rank
      FROM fc_customers c
      WHERE (c.customer_code LIKE @codePrefix OR c.customer_name LIKE @namePrefix)
        AND ${HAS_CODE}
      ORDER BY match_rank, c.customer_name
    `);
}

function phaseB(pool: Pool, name: string, take: number, exclude: readonly string[]) {
  const pn = likePatterns(name);
  const req = pool.request()
    .input('take', sql.Int, take)
    .input('contains', textParamType(pn.contains), pn.contains);
  const notIn = bindExclusions(req, 'c.customer_code', 'ex', exclude, textParamType);
  return req.query<CustomerRow>(`
    SELECT TOP (@take) c.customer_code, c.customer_name, c.agreement_count, 4 AS match_rank
    FROM fc_customers c
    WHERE c.customer_name LIKE @contains AND ${HAS_CODE}${notIn}
    ORDER BY c.customer_name
  `);
}

export function customerHref(code: string): string {
  return `/customers?${new URLSearchParams({ code })}`;
}

function agreementsChip(count: number | null): string | undefined {
  if (count == null || !Number.isFinite(Number(count))) return undefined;
  const n = Number(count);
  return `${n} agreement${n === 1 ? '' : 's'}`;
}

function toHit(r: CustomerRow & { customer_code: string }): SearchHit {
  const code = r.customer_code.trim();
  return {
    entity: 'customer',
    id: code,
    primary: r.customer_name?.trim() || code,
    secondary: chips([code, agreementsChip(r.agreement_count)]),
    href: customerHref(code),
    match: matchOf(CUSTOMER_MATCH, r.match_rank),
  };
}

const hasCode = (r: CustomerRow): r is CustomerRow & { customer_code: string } =>
  typeof r.customer_code === 'string' && r.customer_code.trim() !== '';

export async function searchCustomers(term: string, take: number): Promise<EntityResult> {
  // Codes are stored upper-case; matching on the upper-cased term keeps a
  // case-sensitive collation working. Names match as typed.
  const code = term.toUpperCase();
  const pool = (await getReadPool()) as unknown as Pool;
  const want = take + 1;

  let rows = (await phaseA(pool, code, term, want)).recordset.filter(hasCode);
  if (term.length >= SEARCH_CONTAINS_MIN_CHARS && rows.length < want) {
    const more = await phaseB(pool, term, want - rows.length, rows.map((r) => r.customer_code));
    rows = [...rows, ...more.recordset.filter(hasCode)];
  }
  return { hits: rows.slice(0, take).map(toHit), truncated: rows.length > take };
}
