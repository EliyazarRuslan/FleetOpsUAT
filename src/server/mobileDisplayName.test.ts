import { describe, expect, it } from 'vitest';
import { pickMobileFullName } from './mobileDisplayName';

const email = 'ccr_1634@goldbell.com.sg';

describe('pickMobileFullName', () => {
  it('prefers the web Users name over the SSO display name', () => {
    expect(pickMobileFullName({ email, webFullName: 'Yong Chee Kong', ssoName: 'CCR_1634', existing: 'CCR_1634' }))
      .toBe('Yong Chee Kong');
  });

  it('keeps an existing curated name when there is no web user', () => {
    expect(pickMobileFullName({ email, webFullName: null, ssoName: 'CCR_1634', existing: 'Yong Chee Kong' }))
      .toBe('Yong Chee Kong');
  });

  it('uses the SSO name for a brand-new account with no web user', () => {
    expect(pickMobileFullName({ email, webFullName: '  ', ssoName: 'Jane Tan', existing: null })).toBe('Jane Tan');
  });

  it('falls back to the email local part', () => {
    expect(pickMobileFullName({ email, webFullName: null, ssoName: '', existing: '' })).toBe('ccr_1634');
  });

  it('caps the name at 255 characters', () => {
    expect(pickMobileFullName({ email, webFullName: 'x'.repeat(300) })).toHaveLength(255);
  });
});
