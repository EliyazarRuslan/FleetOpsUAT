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

  it('removes an IIS source port from an IPv4 proxy value', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '10.242.5.9:50769' }))).toBe('10.242.5.9');
    expect(getClientIp(req({ 'x-real-ip': '10.10.0.68:59763' }))).toBe('10.10.0.68');
  });

  it('normalizes bracketed IPv6 proxy values with ports', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '[2001:db8::1]:443' }))).toBe('2001:db8::1');
  });

  it('preserves a raw IPv6 address', () => {
    expect(getClientIp(req({ 'x-real-ip': '2001:db8::1' }))).toBe('2001:db8::1');
  });

  it("groups malformed proxy values under 'unknown'", () => {
    expect(getClientIp(req({ 'x-forwarded-for': 'attacker-controlled' }))).toBe('unknown');
  });
});
