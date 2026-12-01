import { describe, expect, it } from 'vitest';
import { base64UrlToBytes, detectPlatform, isAppProxyHost, isPushOnlyRegistration, pushReadiness } from './pushClient';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

describe('detectPlatform', () => {
  it('tells iPhone from Android', () => {
    expect(detectPlatform(IPHONE)).toBe('ios');
    expect(detectPlatform(ANDROID)).toBe('android');
  });
});

describe('pushReadiness', () => {
  const base = { platform: 'android' as const, standalone: false, hasServiceWorker: true, hasPushManager: true, permission: 'default' as const };
  it('iPhone outside the home-screen app must install first, even if APIs look present', () => {
    expect(pushReadiness({ ...base, platform: 'ios' })).toBe('needs-install');
  });
  it('iPhone home-screen app is ready', () => {
    expect(pushReadiness({ ...base, platform: 'ios', standalone: true })).toBe('ready');
  });
  it('Android Chrome tab is ready without installing', () => {
    expect(pushReadiness(base)).toBe('ready');
  });
  it('denied permission is blocked; missing APIs unsupported', () => {
    expect(pushReadiness({ ...base, permission: 'denied' })).toBe('blocked');
    expect(pushReadiness({ ...base, hasPushManager: false })).toBe('unsupported');
    expect(pushReadiness({ ...base, permission: 'unsupported' })).toBe('unsupported');
  });
});

describe('base64UrlToBytes', () => {
  it('decodes url-safe base64 without padding', () => {
    expect(Array.from(base64UrlToBytes('_-8'))).toEqual([0xff, 0xef]);
  });
});

describe('App Proxy worker rules', () => {
  it('knows the App Proxy hosts', () => {
    expect(isAppProxyHost('fleetopsmobile-goldbellcorp.msappproxy.net')).toBe(true);
    expect(isAppProxyHost('fleetops.goldbell.com.sg')).toBe(false);
  });
  it('keeps only the alerts-only worker', () => {
    const reg = (url: string) => ({ active: { scriptURL: url } }) as unknown as ServiceWorkerRegistration;
    expect(isPushOnlyRegistration(reg('https://x.msappproxy.net/sw-push.js'))).toBe(true);
    expect(isPushOnlyRegistration(reg('https://x.msappproxy.net/sw.js'))).toBe(false);
  });
});
