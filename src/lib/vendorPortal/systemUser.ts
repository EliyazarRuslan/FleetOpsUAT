// VENDOR_PORTAL_SYSTEM_USER_ID: the staff user (users.id, INT) that initiates a
// vendor quote's approval when neither the releaser (quotations.released_by)
// nor the workshop job's creator is known. Required when the portal is on —
// checked at startup with the JWT secrets (src/lib/jwt-secrets.ts).

type Env = Record<string, string | undefined>;

/** The configured system staff user id, or null when unset / not a positive INT. */
export function vendorPortalSystemUserId(env: Env = process.env): number | null {
  const raw = (env.VENDOR_PORTAL_SYSTEM_USER_ID ?? '').trim();
  if (!/^\d{1,10}$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 && id <= 2_147_483_647 ? id : null;
}
