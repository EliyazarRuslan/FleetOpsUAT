// Free text that reaches a vendor (rejection reasons, approver notes, CCR
// scope/remarks) is written by staff and may carry contact details of staff or
// customers. Pure redaction — applied at every vendor-facing mapper.

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
/** Singapore numbers: optional +65 / 65 prefix, 8 digits starting 6/8/9,
 *  optionally split 4+4 by a space or hyphen. */
const SG_PHONE = /(?<!\d)(?:\+?65[\s-]?)?[689]\d{3}[\s-]?\d{4}(?!\d)/g;

export function redactContactInfo(text: string): string {
  return text.replace(EMAIL, '[hidden]').replace(SG_PHONE, '[phone hidden]');
}

/** Null-safe wrapper: blank → null, otherwise redacted and trimmed. */
export function redactNullable(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : redactContactInfo(s).trim();
}
