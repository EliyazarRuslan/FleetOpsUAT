/**
 * Display name to store on mobile_users.full_name at login.
 *
 * The web Users record is the name master — admins curate "Yong Chee Kong"
 * there. Shared CCR/SRT Entra accounts carry a code-style displayName
 * ("CCR_1634"), so the SSO name must never overwrite a curated name: web
 * name → existing mobile name → SSO display name → email local part.
 */
export function pickMobileFullName(input: {
  email: string;
  webFullName?: string | null;
  existing?: string | null;
  ssoName?: string | null;
}): string {
  const first = [input.webFullName, input.existing, input.ssoName]
    .map((v) => (v ?? '').trim())
    .find((v) => v !== '');
  return (first ?? input.email.split('@')[0]).slice(0, 255);
}
