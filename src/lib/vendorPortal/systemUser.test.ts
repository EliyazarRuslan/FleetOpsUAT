import { describe, it, expect } from 'vitest';
import { vendorPortalSystemUserId } from './systemUser';

describe('vendorPortalSystemUserId', () => {
  it('parses a positive INT', () => {
    expect(vendorPortalSystemUserId({ VENDOR_PORTAL_SYSTEM_USER_ID: '42' })).toBe(42);
    expect(vendorPortalSystemUserId({ VENDOR_PORTAL_SYSTEM_USER_ID: ' 7 ' })).toBe(7);
  });

  it.each([undefined, '', '0', '-3', '1.5', 'abc', '12abc', '2147483648', '99999999999'])('null for %s', (raw) => {
    expect(vendorPortalSystemUserId({ VENDOR_PORTAL_SYSTEM_USER_ID: raw })).toBeNull();
  });
});
