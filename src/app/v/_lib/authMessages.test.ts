import { describe, expect, it } from 'vitest';
import { VendorApiError } from '@/lib/vendorPortal/client';
import { authErrorMessage, minutesFrom } from './authMessages';

describe('authErrorMessage', () => {
  it('keeps the server wording for 401 / 423 and phrases 429 in whole minutes', () => {
    expect(authErrorMessage(new VendorApiError(401, 'Invalid username or password'))).toBe('Invalid username or password');
    expect(authErrorMessage(new VendorApiError(423, 'Account locked — try again after 14:05'))).toBe('Account locked — try again after 14:05');
    expect(authErrorMessage(new VendorApiError(429, 'x', { retryAfterSeconds: 61 }))).toBe('Too many attempts — try again in 2 min');
    expect(authErrorMessage(new Error('boom'))).toBe('Sign in failed. Try again.');
  });

  it('never says 0 min', () => {
    expect(minutesFrom(5)).toBe(1);
    expect(minutesFrom(undefined)).toBe(1);
    expect(minutesFrom(900)).toBe(15);
  });
});
