/** Default landing screen after mobile sign-in. */
export const MOBILE_HOME = '/m/assignments';

/** A return destination is only honoured inside the mobile app; anything else lands on Jobs. */
export function safeMobileNext(next: string | null | undefined): string {
  return next && next.startsWith('/m') ? next : MOBILE_HOME;
}

/**
 * Cookie-free mobile Microsoft sign-in entry. The server re-sanitises
 * `redirect` (`resolveSsoStartRedirect`); this only keeps the client honest.
 */
export function mobileSsoStartUrl(next: string = MOBILE_HOME): string {
  return `/api/mobile/auth/sso/start?redirect=${encodeURIComponent(safeMobileNext(next))}`;
}
