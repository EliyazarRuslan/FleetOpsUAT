import { checkRateLimit, peekRateLimit, resetRateLimit } from './rate-limit';

const WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_LIMITS = {
  ip: { max: 30, windowMs: WINDOW_MS },
  email: { max: 5, windowMs: WINDOW_MS },
};

export const WEB_LOGIN_FAIL_LIMITS = { prefix: 'login:fail', ...PASSWORD_LIMITS };
export const MOBILE_LOGIN_FAIL_LIMITS = { prefix: 'mobile-login:fail', ...PASSWORD_LIMITS };
export const MOBILE_SSO_LIMIT = { max: 60, windowMs: WINDOW_MS };

// A shared office IP keeps its failures across successful logins. Until the
// request passes validation, only the IP can be charged for a failed attempt.
export function loginFailures(limits: typeof PASSWORD_LIMITS & { prefix: string }, ip: string) {
  const ipKey = `${limits.prefix}:ip:${ip}`;
  const emailKey = (email: string) => `${limits.prefix}:email:${email}`;

  return {
    peekIp: () => peekRateLimit(ipKey, limits.ip),
    peekEmail: (email: string) => peekRateLimit(emailKey(email), limits.email),
    /** Charge a failed attempt. `*Filled` is true only for the failure that fills a bucket (once per window). */
    async count(email?: string): Promise<{ ipFilled: boolean; emailFilled: boolean }> {
      const [ipResult, emailResult] = await Promise.all([
        checkRateLimit(ipKey, limits.ip),
        email ? checkRateLimit(emailKey(email), limits.email) : null,
      ]);
      const filled = (r: { allowed: boolean; remaining: number } | null) => !!r && r.allowed && r.remaining === 0;
      return { ipFilled: filled(ipResult), emailFilled: filled(emailResult) };
    },
    resetEmail: (email: string) => resetRateLimit(emailKey(email), limits.email),
  };
}
