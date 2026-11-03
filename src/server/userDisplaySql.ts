/**
 * SQL fragments for showing a user as a human name.
 *
 * `users.full_name` is optional, so every display falls back to the email —
 * a blank or missing name must never surface as "Unknown" while we know who
 * the user is. Callers pass table aliases / column refs from constants only;
 * they are validated as plain identifiers before interpolation.
 */

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const COLUMN_REF = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;

function assertSafe(value: string, pattern: RegExp): string {
  if (!pattern.test(value)) throw new Error(`Unsafe SQL identifier: ${value}`);
  return value;
}

/** full_name (trimmed, non-blank) → email, for a joined `users` alias. */
export function userDisplayNameSql(alias: string): string {
  const a = assertSafe(alias, IDENTIFIER);
  return `COALESCE(NULLIF(LTRIM(RTRIM(${a}.full_name)), ''), ${a}.email)`;
}

/**
 * Display value for a free-text "requested by" column that may hold either a
 * name or a numeric users.id (the workflow projector stores the id). Pair with
 * {@link requesterJoinSql}; a non-numeric value keeps its stored text.
 */
export function requesterDisplaySql(column: string, alias: string): string {
  const col = assertSafe(column, COLUMN_REF);
  const a = assertSafe(alias, IDENTIFIER);
  return `COALESCE(NULLIF(LTRIM(RTRIM(${a}.full_name)), ''), ${a}.email, NULLIF(LTRIM(RTRIM(${col})), ''))`;
}

/** Joins `users` only when the stored requester value is an integer id. */
export function requesterJoinSql(column: string, alias: string): string {
  const col = assertSafe(column, COLUMN_REF);
  const a = assertSafe(alias, IDENTIFIER);
  return `LEFT JOIN users ${a} ON ${a}.id = TRY_CAST(${col} AS INT)`;
}
