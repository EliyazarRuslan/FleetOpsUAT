// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const nav = vi.hoisted(() => ({ qs: '', replace: vi.fn() }));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(nav.qs),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => '/settings',
}));
vi.mock('./_components/SettingsSectionPane', () => ({
  default: ({ section }: { section: string }) => <div data-testid="pane">{section}</div>,
}));

import SettingsPage from './page';

let client: QueryClient;
function Page() {
  return (
    <QueryClientProvider client={client}>
      <SettingsPage />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  nav.qs = '';
  nav.replace.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(
    JSON.stringify({ success: true, data: { role: 'super_admin', roles: ['super_admin'] } }), { status: 200 },
  )));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pane = () => screen.getByTestId('pane').textContent;
const activeNav = (name: string) => screen.findByRole('button', { name, current: 'page' });

describe('Settings ?section= deep link', () => {
  it('opens the section named in the URL on first render', async () => {
    nav.qs = 'section=ai-providers';
    render(<Page />);
    expect(pane()).toBe('ai-providers');
    expect(await activeNav('AI Providers')).toBeTruthy();
  });

  it('follows a same-route navigation to another ?section= after mount', async () => {
    nav.qs = 'section=users';
    const { rerender } = render(<Page />);
    await activeNav('Users');
    expect(pane()).toBe('users');

    nav.qs = 'section=ai-providers';
    rerender(<Page />);
    expect(pane()).toBe('ai-providers');
    expect(await activeNav('AI Providers')).toBeTruthy();
  });

  it('switches back when the same link is followed again after a nav click', async () => {
    nav.qs = 'section=ai-providers';
    const { rerender } = render(<Page />);
    fireEvent.click(await activeNav('AI Providers'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Users' })[0]);
    // The section lives in the URL: a nav click writes it and the URL drives the pane.
    expect(nav.replace).toHaveBeenLastCalledWith('/settings?section=users', { scroll: false });
    nav.qs = 'section=users';
    rerender(<Page />);
    expect(pane()).toBe('users');
    nav.qs = 'section=ai-providers';
    rerender(<Page />);
    expect(pane()).toBe('ai-providers');
  });

  it('a nav click writes the section to the URL, which switches the pane', async () => {
    const { rerender } = render(<Page />);
    await activeNav('Users');
    fireEvent.click((await screen.findAllByRole('button', { name: 'AI Providers' }))[0]);
    expect(nav.replace).toHaveBeenLastCalledWith('/settings?section=ai-providers', { scroll: false });
    nav.qs = 'section=ai-providers';
    rerender(<Page />);
    expect(pane()).toBe('ai-providers');
    expect(await activeNav('AI Providers')).toBeTruthy();
  });

  it('ignores an unknown section and resolves aliases', () => {
    nav.qs = 'section=nope';
    const { rerender } = render(<Page />);
    expect(pane()).toBe('users');
    nav.qs = 'section=module-access';
    rerender(<Page />);
    expect(pane()).toBe('access-control');
  });
});
