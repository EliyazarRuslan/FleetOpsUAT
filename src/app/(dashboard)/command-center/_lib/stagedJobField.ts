/**
 * One edited field laid over a job before the server answers. A new agreement number has no
 * known status yet, so the old number's status must not sit beside it.
 */
export function withStagedField<T extends object>(job: T, field: string, value: unknown): T {
  if (field !== 'agreementNo') return { ...job, [field]: value };
  return { ...job, agreementNo: value || null, agreementStatus: null, agreementSource: 'MANUAL' };
}
