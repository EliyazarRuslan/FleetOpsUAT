import { describe, expect, it } from 'vitest';
import { alertsCardState, badgeText, timeAgo } from './notificationModel';

describe('timeAgo', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  it.each([
    ['2026-12-01T09:59:30Z', 'just now'],
    ['2026-12-01T09:55:00Z', '5 min ago'],
    ['2026-12-01T07:00:00Z', '3 h ago'],
    ['2026-11-30T09:00:00Z', 'yesterday'],
    ['2026-11-27T10:00:00Z', '4 days ago'],
    ['2026-11-01T10:00:00Z', '1 Nov'],
  ])('%s → %s', (iso, text) => {
    expect(timeAgo(iso, now)).toBe(text);
  });
});

describe('badgeText', () => {
  it('hides at zero, caps at 9+', () => {
    expect(badgeText(0)).toBeNull();
    expect(badgeText(3)).toBe('3');
    expect(badgeText(12)).toBe('9+');
  });
});

describe('alertsCardState', () => {
  it('server without push keys wins over everything', () => {
    expect(alertsCardState({ serverConfigured: false, readiness: 'ready', onForThisPhone: true })).toBe('server-off');
  });
  it('iPhone in Safari must install first', () => {
    expect(alertsCardState({ serverConfigured: true, readiness: 'needs-install', onForThisPhone: false })).toBe('needs-install');
  });
  it('blocked and unsupported pass through', () => {
    expect(alertsCardState({ serverConfigured: true, readiness: 'blocked', onForThisPhone: false })).toBe('blocked');
    expect(alertsCardState({ serverConfigured: true, readiness: 'unsupported', onForThisPhone: false })).toBe('unsupported');
  });
  it('ready → on/off by this phone', () => {
    expect(alertsCardState({ serverConfigured: true, readiness: 'ready', onForThisPhone: true })).toBe('on');
    expect(alertsCardState({ serverConfigured: true, readiness: 'ready', onForThisPhone: false })).toBe('off');
  });
});
