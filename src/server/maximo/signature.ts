// The one place the approved-quotation signature is formatted. TypeScript never
// builds or parses it: the database computes it, stores it and compares it.
// Alias `q` is quotations. `window` is the same expression over the whole
// result set (one value repeated on every row), `group` is per GROUP BY.

const aggregates = (over: string): string =>
  `CONCAT(COUNT(*)${over}, '|', CONVERT(VARCHAR(24), CAST(SUM(q.subtotal)${over} AS DECIMAL(14,2))), '|', ` +
  `CONVERT(VARCHAR(24), CAST(SUM(q.total_amount)${over} AS DECIMAL(14,2))), '|', MAX(q.id)${over}, '|', SUM(q.revision)${over})`;

export function approvedSignatureSql(form: 'group' | 'window'): string {
  return aggregates(form === 'window' ? ' OVER ()' : '');
}
