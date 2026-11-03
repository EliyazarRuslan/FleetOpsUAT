interface MeUser { full_name?: string | null; email?: string | null }

/** /api/auth/me replies `{ success, data: {...} }`; older callers expected `user`. */
export interface AuthMePayload {
  success?: boolean;
  data?: MeUser;
  user?: MeUser;
}

/** Display name for the signed-in user: full name, else email, else ''. */
export function currentUserNameFrom(payload: AuthMePayload | undefined): string {
  const me = payload?.data ?? payload?.user;
  return me?.full_name?.trim() || me?.email?.trim() || '';
}
