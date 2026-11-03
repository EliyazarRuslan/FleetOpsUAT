import { describe, expect, it } from 'vitest';
import { currentUserNameFrom } from './currentUserName';

describe('currentUserNameFrom', () => {
  it('reads the name from the /api/auth/me payload (data.full_name)', () => {
    expect(currentUserNameFrom({ success: true, data: { full_name: 'Effendy Mohd Mohtar', email: 'e@x.sg' } })).toBe('Effendy Mohd Mohtar');
  });
  it('falls back to the email when the name is blank', () => {
    expect(currentUserNameFrom({ success: true, data: { full_name: ' ', email: 'e@x.sg' } })).toBe('e@x.sg');
  });
  it('still accepts the legacy user.* shape and returns "" when signed out', () => {
    expect(currentUserNameFrom({ success: true, user: { full_name: 'Legacy' } })).toBe('Legacy');
    expect(currentUserNameFrom(undefined)).toBe('');
  });
});
