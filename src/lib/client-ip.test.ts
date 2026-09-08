import { describe, it, expect } from 'vitest';
import { getClientIp } from './client-ip';

function req(headers: Record<string, string>) {
  return { headers: new Headers(headers) };
}

describe('getClientIp', () => {
  it('takes the rightmost X-Forwarded-For hop (appended by the trusted proxy)', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '203.0.113.9, 10.88.0.5' }))).toBe('10.88.0.5');
  });

  it('trims a single-hop header', () => {
    expect(getClientIp(req({ 'x-forwarded-for': ' 203.0.113.9 ' }))).toBe('203.0.113.9');
  });

  it('falls back to X-Real-IP', () => {
    expect(getClientIp(req({ 'x-real-ip': '198.51.100.7' }))).toBe('198.51.100.7');
  });

  it("returns 'unknown' when neither header is present", () => {
    expect(getClientIp(req({}))).toBe('unknown');
  });

  it("returns 'unknown' when the last hop is empty and no X-Real-IP", () => {
    expect(getClientIp(req({ 'x-forwarded-for': '203.0.113.9,' }))).toBe('unknown');
  });

  it('falls back to X-Real-IP when the last XFF hop is empty', () => {
    expect(
      getClientIp(req({ 'x-forwarded-for': '203.0.113.9,', 'x-real-ip': '198.51.100.7' })),
    ).toBe('198.51.100.7');
  });

  it('trims X-Real-IP', () => {
    expect(getClientIp(req({ 'x-real-ip': ' 198.51.100.7 ' }))).toBe('198.51.100.7');
  });
});
