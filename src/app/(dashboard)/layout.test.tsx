// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { ASSISTANT_OPEN_KEY, historyKey } from '@/components/assistant/assistantTabs';
import { renderToStaticMarkup } from 'react-dom/server';
import { THEME_BOOT_SOURCE } from '@/lib/theme/boot';
import RootLayout from '../layout';
import DashboardLayout from './layout';

const nav = vi.hoisted(() => {
  const push = vi.fn();
  // Stable like Next's router: the layout's effects depend on it.
  return { push, router: { push }, segment: vi.fn<() => string | null>() };
});
vi.mock('next/navigation', () => ({
  useRouter: () => nav.router, usePathname: () => '/fleet',
  useSelectedLayoutSegment: nav.segment, useServerInsertedHTML: vi.fn(),
}));
vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('next/font/local', () => ({ default: () => ({ variable: 'test-font' }) }));
vi.mock('next/web-vitals', () => ({ useReportWebVitals: vi.fn() }));
vi.mock('@/components/layout/DashboardShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));
vi.mock('@/components/providers/QueryProvider', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/components/providers/SocketListener', () => ({ default: () => null }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-nonce': 'test-nonce' }) }));
vi.mock('@/components/ui/Toast', () => ({ default: () => null }));

const USER = { id: 7, email: 'u@x.sg', full_name: 'User Seven', role: 'cce', must_change_password: false, branch_id: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function seedAssistantStorage() {
  localStorage.setItem(historyKey('fleetops', 7), '[{"role":"user","content":"private question"}]');
  localStorage.setItem(historyKey('general', 7), '[]');
  localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
}

/** Records how much storage was left at the moment of the /login redirect. */
function trackStorageAtRedirect() {
  const seen: number[] = [];
  nav.push.mockImplementation((path: string) => { if (path === '/login') seen.push(localStorage.length); });
  return seen;
}

beforeEach(() => {
  installLocalStorageStub();
  nav.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('puts the nonce-bearing dashboard boot in the head before the body can paint', async () => {
  nav.segment.mockReturnValue('(dashboard)');
  const children = await DashboardLayout({ children: <p>page</p> });
  const markup = renderToStaticMarkup(await RootLayout({ children }));
  const script = `<script nonce="test-nonce">${THEME_BOOT_SOURCE}</script>`;
  expect(markup.indexOf('<head>')).toBeGreaterThan(-1);
  expect(markup.indexOf(script)).toBeGreaterThan(markup.indexOf('<head>'));
  expect(markup.indexOf('</head>')).toBeGreaterThan(markup.indexOf(script));
  expect(markup.indexOf('<body')).toBeGreaterThan(markup.indexOf('</head>'));
  expect(markup.split(THEME_BOOT_SOURCE)).toHaveLength(2);
  expect(markup.indexOf('Loading')).toBeGreaterThan(markup.indexOf('<body'));
});

it.each(['(auth)', 'm', 'q', 'r', 'j', 'v', 'guide', 'design-preview', '_not-found', null])(
  'omits dashboard boot for root segment %s',
  async (segment) => {
    nav.segment.mockReturnValue(segment);
    const markup = renderToStaticMarkup(await RootLayout({ children: <p>page</p> }));
    expect(markup).not.toContain(THEME_BOOT_SOURCE);
  },
);

it('keeps the cached look after a successful auth probe with an unknown theme', async () => {
  const cached = JSON.stringify({ theme: 'plum', mode: 'dark', festive: 'on', userId: USER.id });
  localStorage.setItem('fleetops:theme', cached);
  vi.stubGlobal('fetch', vi.fn(async () => json({ success: true, data: { ...USER, theme: null } })));
  render(await DashboardLayout({ children: <p>page</p> }));
  await screen.findByTestId('shell');
  expect(document.documentElement.dataset).toMatchObject({ theme: 'plum', mode: 'dark', chrome: 'dark' });
  expect(localStorage.getItem('fleetops:theme')).toBe(cached);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps the complete cached look during the auth probe', async () => {
  localStorage.setItem('fleetops:theme', JSON.stringify({ theme: 'vault', mode: 'dark' }));
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  const { unmount } = render(await DashboardLayout({ children: <p>page</p> }));
  expect(document.documentElement.dataset).toMatchObject({ theme: 'vault', mode: 'dark', chrome: 'dark' });
  unmount();
  expect(document.documentElement.dataset.theme).toBeUndefined();
  expect(document.documentElement.dataset.mode).toBeUndefined();
});

describe('dashboard layout clears assistant storage on every redirect to login', () => {
  it('auth gate: a failed /me probe clears storage before redirecting', async () => {
    seedAssistantStorage();
    const seen = trackStorageAtRedirect();
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false }, 401)));
    render(await DashboardLayout({ children: <p>page</p> }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
    expect(seen).toEqual([0]);
  });

  it('auth gate: an unsuccessful /me payload clears storage before redirecting', async () => {
    seedAssistantStorage();
    const seen = trackStorageAtRedirect();
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false })));
    render(await DashboardLayout({ children: <p>page</p> }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
    expect(seen).toEqual([0]);
  });

  it('session watchdog: a 401 on refocus clears storage before redirecting', async () => {
    const fetchMock = vi.fn(async () => json({ success: true, data: USER }));
    vi.stubGlobal('fetch', fetchMock);
    render(await DashboardLayout({ children: <p>page</p> }));
    await screen.findByTestId('shell');
    seedAssistantStorage();
    const seen = trackStorageAtRedirect();
    fetchMock.mockImplementation(async () => json({ success: false }, 401));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
    expect(seen).toEqual([0]);
  });

  it('keeps storage for a signed-in user', async () => {
    seedAssistantStorage();
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: true, data: USER })));
    render(await DashboardLayout({ children: <p>page</p> }));
    await screen.findByTestId('shell');
    expect(localStorage.getItem(historyKey('fleetops', 7))).not.toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
  });
});
