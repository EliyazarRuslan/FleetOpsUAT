// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { ASSISTANT_OPEN_KEY, historyKey } from '@/components/assistant/assistantTabs';
import DashboardLayout from './layout';

const nav = vi.hoisted(() => {
  const push = vi.fn();
  // Stable like Next's router: the layout's effects depend on it.
  return { push, router: { push } };
});
vi.mock('next/navigation', () => ({ useRouter: () => nav.router, usePathname: () => '/fleet' }));
vi.mock('@/components/layout/DashboardShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="shell">{children}</div>,
}));
vi.mock('@/components/providers/QueryProvider', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/components/providers/ThemeProvider', () => ({ ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/components/providers/SocketListener', () => ({ default: () => null }));
vi.mock('@/components/providers/useCachedThemeMode', () => ({ useCachedThemeMode: () => {} }));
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

describe('dashboard layout clears assistant storage on every redirect to login', () => {
  it('auth gate: a failed /me probe clears storage before redirecting', async () => {
    seedAssistantStorage();
    const seen = trackStorageAtRedirect();
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false }, 401)));
    render(<DashboardLayout><p>page</p></DashboardLayout>);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
    expect(seen).toEqual([0]);
  });

  it('auth gate: an unsuccessful /me payload clears storage before redirecting', async () => {
    seedAssistantStorage();
    const seen = trackStorageAtRedirect();
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: false })));
    render(<DashboardLayout><p>page</p></DashboardLayout>);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
    expect(seen).toEqual([0]);
  });

  it('session watchdog: a 401 on refocus clears storage before redirecting', async () => {
    const fetchMock = vi.fn(async () => json({ success: true, data: USER }));
    vi.stubGlobal('fetch', fetchMock);
    render(<DashboardLayout><p>page</p></DashboardLayout>);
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
    render(<DashboardLayout><p>page</p></DashboardLayout>);
    await screen.findByTestId('shell');
    expect(localStorage.getItem(historyKey('fleetops', 7))).not.toBeNull();
    expect(nav.push).not.toHaveBeenCalled();
  });
});
