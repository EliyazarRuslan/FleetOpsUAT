// Vendor password policy (spec §15). Pure; used by admin create/reset and change-password.
export const MIN_PASSWORD_LENGTH = 12;
/** bcrypt silently ignores everything past 72 bytes, so longer passwords are refused. */
export const MAX_PASSWORD_BYTES = 72;

/** Cheap pre-check for the login route: reject before running bcrypt.compare. */
export function isPasswordTooLong(password: string): boolean {
  return new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES;
}

const COMMON = new Set([
  'password1234', '123456789012', 'qwertyuiop12', 'goldbell1234', 'welcome12345',
  'password@123', 'admin1234567', 'p@ssw0rd1234', 'iloveyou1234', 'abcdefgh1234',
]);

export function passwordProblems(password: string, username: string): string[] {
  if (isPasswordTooLong(password)) return [`At most ${MAX_PASSWORD_BYTES} bytes (about ${MAX_PASSWORD_BYTES} characters)`];
  const problems: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) problems.push(`At least ${MIN_PASSWORD_LENGTH} characters`);
  const user = username.trim().toLowerCase();
  const local = user.split('@')[0] ?? '';
  const lower = password.toLowerCase();
  if (user && (lower.includes(user) || (local.length >= 4 && lower.includes(local)))) {
    problems.push('Must not contain your username');
  }
  if (password !== password.trim()) problems.push('Must not start or end with a space');
  if (COMMON.has(lower)) problems.push('Too common — choose another');
  return problems;
}
