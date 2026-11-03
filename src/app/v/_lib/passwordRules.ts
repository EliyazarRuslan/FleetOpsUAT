import { MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH, passwordProblems } from '@/lib/vendorPortal/password';

export interface PasswordRule {
  id: string;
  label: string;
  met: boolean;
}

export interface PasswordDraft {
  current: string;
  next: string;
  confirm: string;
  username: string;
}

/**
 * The live checklist. Server policy comes from `passwordProblems` (one source
 * of truth); the last two rules mirror the route's own checks — new must
 * differ from current — plus the confirm field matching.
 */
export function passwordRules({ current, next, confirm, username }: PasswordDraft): PasswordRule[] {
  const problems = new Set(passwordProblems(next, username));
  const typed = next.length > 0;
  const policy = (id: string, label: string, problem: string): PasswordRule => ({
    id,
    label,
    met: typed && !problems.has(problem),
  });
  const tooLong = `At most ${MAX_PASSWORD_BYTES} bytes (about ${MAX_PASSWORD_BYTES} characters)`;
  return [
    policy('length', `At least ${MIN_PASSWORD_LENGTH} characters`, `At least ${MIN_PASSWORD_LENGTH} characters`),
    policy('max', `No more than ${MAX_PASSWORD_BYTES} characters`, tooLong),
    policy('username', 'Does not contain your username', 'Must not contain your username'),
    policy('spaces', 'No space at the start or end', 'Must not start or end with a space'),
    policy('common', 'Not a common password', 'Too common — choose another'),
    { id: 'different', label: 'Different from your current password', met: typed && next !== current },
    { id: 'match', label: 'Both new passwords match', met: typed && next === confirm },
  ];
}

export const allRulesMet = (rules: PasswordRule[]) => rules.every((r) => r.met);
