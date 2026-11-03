/**
 * Directory search for `/api/customers`: customer name or code, or any plate
 * / vehicle number on one of the customer's agreements. Values are always
 * bound as parameters (@q, @qPlate); this text is the only SQL.
 */
export const CUSTOMER_SEARCH_WHERE = `WHERE (
  c.customer_name LIKE @q
  OR c.customer_code LIKE @q
  OR EXISTS (
    SELECT 1 FROM fc_agreements a
    WHERE a.customer_code = c.customer_code
      AND (a.asset_num LIKE @q OR REPLACE(a.asset_registration_no, ' ', '') LIKE @qPlate)
  )
)`;

export interface CustomerSearchParams {
  q: string;
  /** Spaces removed, so "SNC 1234" finds a plate stored as "SNC1234". */
  qPlate: string;
}

export function customerSearchParams(raw: string): CustomerSearchParams | null {
  const text = raw.trim();
  if (!text) return null;
  return { q: `%${text}%`, qPlate: `%${text.replace(/\s+/g, '')}%` };
}
