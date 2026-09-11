/** A recorded date, not an overdue/deadline calculation. Future dates qualify too. */
export function hasReadyToReturnDate(value: string | null): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value) || !Number.isFinite(Date.parse(value))) return false;
  const day = value.slice(0, 10);
  return new Date(`${day}T00:00:00.000Z`).toISOString().slice(0, 10) === day;
}
