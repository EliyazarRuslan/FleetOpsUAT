/**
 * Service / test accounts — logins that exist for administration, security
 * testing (VAPT) or automation, not real staff. They must never be offered in
 * a people picker (assignee, approver, CCE/CCR/SRT, sales exec, crew), but they
 * stay visible in Settings → Users so admins can still manage them.
 *
 * The `users` / `mobile_users` tables have no flag for this, so the rule is a
 * constant list plus a few naming patterns. Add new accounts to
 * SERVICE_ACCOUNT_EMAILS rather than inventing a new pattern.
 */

/** Exact logins known to be service / test accounts (lower-case). */
export const SERVICE_ACCOUNT_EMAILS: readonly string[] = [
  'admin@fleetops.local',
  'appadmin@goldbell.com.sg',
  'admin@gbcr.com',
];

/** Domains that are never real mailboxes. */
const SERVICE_DOMAINS: readonly RegExp[] = [/\.local$/, /^localhost$/, /^example\.(com|org|net)$/, /^test$/];

/** Mailbox names used only by system logins. */
const SERVICE_LOCAL_PARTS: readonly string[] = [
  'admin', 'administrator', 'root', 'system', 'service', 'svc', 'noreply', 'no-reply',
];

const VAPT = /^vapt/i;
const VAPT_IN_NAME = /\bvapt/i;
const TEST_ID = /^test[\s_.-]*\d*$/i;
const APP_ADMIN = /^app[\s_.-]?admin$/i;

export interface PersonIdentity {
  email?: string | null;
  name?: string | null;
}

function splitEmail(email: string): { local: string; domain: string } {
  const at = email.lastIndexOf('@');
  return at < 0 ? { local: email, domain: '' } : { local: email.slice(0, at), domain: email.slice(at + 1) };
}

function emailLooksLikeService(email: string): boolean {
  if (SERVICE_ACCOUNT_EMAILS.includes(email)) return true;
  const { local, domain } = splitEmail(email);
  if (SERVICE_DOMAINS.some((re) => re.test(domain))) return true;
  if (SERVICE_LOCAL_PARTS.includes(local)) return true;
  return VAPT.test(local) || TEST_ID.test(local) || APP_ADMIN.test(local);
}

function nameLooksLikeService(name: string): boolean {
  return VAPT_IN_NAME.test(name) || TEST_ID.test(name) || APP_ADMIN.test(name);
}

/** True when the login is a service / test account (see module doc). */
export function isServiceAccount(person: PersonIdentity): boolean {
  const email = person.email?.trim().toLowerCase() ?? '';
  const name = person.name?.trim() ?? '';
  return (email !== '' && emailLooksLikeService(email)) || (name !== '' && nameLooksLikeService(name));
}

/** Returns a new array without service / test accounts. Order is preserved. */
export function withoutServiceAccounts<T>(rows: readonly T[], identify: (row: T) => PersonIdentity): T[] {
  return rows.filter((row) => !isServiceAccount(identify(row)));
}
