import { describe, expect, it } from 'vitest';
import { defaultApi, resolveApi, type Scene } from './scene';

const base: Scene = { id: 't', kind: 'desktop', path: '/x', api: [], marks: [] };
const withApi = (api: Scene['api']): Scene => ({ ...base, api });
const u = (p: string) => new URL(p, 'http://localhost:4031');

describe('resolveApi', () => {
  it('picks the first matching route', () => {
    const s = withApi([
      { match: '/api/a', body: { n: 1 } },
      { match: /\/api\/a/, body: { n: 2 } },
    ]);
    expect(resolveApi(s, 'GET', u('/api/a')).body).toEqual({ n: 1 });
  });

  it('matches strings on pathname and regexes on pathname plus query', () => {
    const s = withApi([
      { match: '/api/a', body: 'path' },
      { match: /status=open/, body: 'rx' },
    ]);
    expect(resolveApi(s, 'GET', u('/api/a?x=1')).body).toBe('path');
    expect(resolveApi(s, 'GET', u('/api/b?status=open')).body).toBe('rx');
  });

  it('filters by method, case-insensitively', () => {
    const s = withApi([
      { method: 'post', match: '/api/a', body: 'post' },
      { method: 'GET', match: '/api/a', body: 'get' },
    ]);
    expect(resolveApi(s, 'GET', u('/api/a')).body).toBe('get');
    expect(resolveApi(s, 'POST', u('/api/a')).body).toBe('post');
  });

  it('passes the URL to function bodies', () => {
    const s = withApi([{ match: '/api/a', body: (url: URL) => ({ q: url.searchParams.get('q') }) }]);
    expect(resolveApi(s, 'GET', u('/api/a?q=hi')).body).toEqual({ q: 'hi' });
  });

  it('honours status and defaults to 200', () => {
    const s = withApi([{ match: '/api/a', body: {}, status: 404 }, { match: '/api/b', body: {} }]);
    expect(resolveApi(s, 'GET', u('/api/a')).status).toBe(404);
    expect(resolveApi(s, 'GET', u('/api/b')).status).toBe(200);
  });

  it('answers unmatched calls with an empty list and flags them unmocked', () => {
    const r = resolveApi(base, 'GET', u('/api/zzz?a=1'));
    expect(r).toMatchObject({ status: 200, body: { success: true, data: [] }, unmocked: true });
  });

  it('answers the auth and nav calls by default and lets scene routes override', () => {
    const me = resolveApi(base, 'GET', u('/api/auth/me'));
    expect(me.unmocked).toBeFalsy();
    expect(me.body).toMatchObject({ data: { theme: { theme: 'charcoal', mode: 'light' } } });
    expect(me.body).toMatchObject({ success: true, data: { role: 'super_admin', must_change_password: false } });
    const nav = resolveApi(base, 'GET', u('/api/me/nav')).body as { data: string[] };
    expect(nav.data).toContain('/command-center');
    const over = withApi([{ match: '/api/auth/me', body: { custom: true } }]);
    expect(resolveApi(over, 'GET', u('/api/auth/me')).body).toEqual({ custom: true });
  });

  it('derives the signed-in user from scene roles', () => {
    const me = defaultApi({ ...base, roles: ['finance', 'ccr'] });
    const hit = me.find((r) => r.match === '/api/auth/me');
    const body = (hit!.body as () => { data: { role: string; roles: string[] } })();
    expect(body.data.role).toBe('finance');
    expect(body.data.roles).toEqual(['finance', 'ccr']);
  });
});
