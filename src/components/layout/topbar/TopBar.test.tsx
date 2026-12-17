// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { useOverlay } from '@/components/providers/useOverlay';
import { AssistantProvider } from '@/components/assistant/AssistantProvider';
import { useAssistant } from '@/components/assistant/useAssistant';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { ASSISTANT_OPEN_KEY, historyKey } from '@/components/assistant/assistantTabs';
import TopBar from './TopBar';

const nav = vi.hoisted(() => ({ push: vi.fn(), pathname: '/fleet' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => nav.pathname }));
vi.mock('../useVisibleNav', () => ({ useVisibleNav: () => [] }));
vi.mock('../MobileNav', () => ({ default: () => null }));

afterEach(() => { cleanup(); vi.unstubAllEnvs(); nav.pathname = '/fleet'; });

function AssistantProbe() {
  return <span data-testid="assistant">{useAssistant().open ? 'open' : 'closed'}</span>;
}

function OverlayProbe() {
  return <span data-testid="overlay">{useOverlay().activeOverlay ?? 'none'}</span>;
}

const user = { full_name: 'Mohd Eliyazar', email: 'e@x.sg', role: 'cce', roles: ['cce' as const] };

describe('TopBar', () => {
  it('renders breadcrumb, search, live pill, assistant, theme and account', () => {
    render(<OverlayProvider><TopBar user={user} /><OverlayProbe /></OverlayProvider>);
    expect(screen.getByText('Fleet')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Search pages and records' })).toBeTruthy();
    // Two polite regions: the live pill and the search results announcer.
    expect(screen.getAllByRole('status').some((el) => el.hasAttribute('data-status'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Ask FleetOps Assistant' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Theme:/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Account menu' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /notification/i })).toBeNull();
  });
  it('shows a single current crumb on a list and leaves the heading to the page', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.querySelector('[aria-current="page"]')?.textContent).toBe('Fleet');
    expect(within(trail).queryByRole('link')).toBeNull();
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });

  it('links the user trail and swaps it for Back on phones', () => {
    nav.pathname = '/settings/users/42';
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.parentElement?.classList.contains('[container-type:inline-size]')).toBe(true);
    const list = within(trail).getByRole('list');
    expect(list.classList.contains('max-sm:hidden')).toBe(true);
    const settings = within(list).getByRole('link', { name: 'Settings' });
    expect(settings.getAttribute('href')).toBe('/settings');
    expect(settings.closest('li')?.classList.contains('@[28rem]:flex')).toBe(true);
    const users = within(list).getByRole('link', { name: 'Users' });
    expect(users.getAttribute('href')).toBe('/settings?section=users');
    expect(users.classList).toContain('truncate');
    expect(users.closest('li')?.classList).toContain('sm:flex');
    expect(users.closest('li')?.classList).not.toContain('@[28rem]:flex');
    expect(list.querySelector('[aria-current="page"]')?.textContent).toBe('Details');
    const back = within(trail).getByRole('link', { name: 'Back to Users' });
    expect(back.firstChild?.textContent).toBe('Back');
    expect(back.querySelector('.sr-only')?.textContent?.trim()).toBe('to Users');
    expect(back.getAttribute('href')).toBe('/settings?section=users');
    expect(back.classList.contains('sm:hidden')).toBe(true);
  });

  it('links the phone Back action to the reports list for a dynamic report key', () => {
    nav.pathname = '/reports/fleet-summary';
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    expect(screen.getByRole('link', { name: 'Back to Reports' }).getAttribute('href')).toBe('/reports');
  });

  it('links the Incidents tab and returns to the case when incidents are enabled', () => {
    vi.stubEnv('NEXT_PUBLIC_ACCIDENT_SAS_ENABLED', 'true');
    nav.pathname = '/accidents/incidents/abc/statements/def';
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(trail.getByRole('link', { name: 'Incidents' }).getAttribute('href')).toBe('/accidents?tab=incidents');
    expect(trail.getByRole('link', { name: 'Back to Statements' }).getAttribute('href')).toBe('/accidents?tab=incidents&case=abc');
  });

  it('shows disabled incident ancestors as text and returns to the nearest linked page', () => {
    vi.stubEnv('NEXT_PUBLIC_ACCIDENT_SAS_ENABLED', 'false');
    nav.pathname = '/accidents/incidents/abc/statements/def';
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    const list = trail.getByRole('list');
    expect(within(list).getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/accidents']);
    expect(within(list).getByRole('link').closest('li')?.classList).toContain('sm:flex');
    expect(within(list).getByText('Incidents')).toBeTruthy();
    expect(within(list).getByText('Statements')).toBeTruthy();
    expect(within(list).getAllByText('Details')).toHaveLength(2);
    expect(list.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(list.lastElementChild?.getAttribute('aria-current')).toBe('page');
    expect(trail.getByRole('link', { name: 'Back to Accident' }).getAttribute('href')).toBe('/accidents');
  });

  it('reserves 44px phone targets for the top bar actions alongside Back', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    for (const name of ['Open search', 'Ask FleetOps Assistant', /^Theme:/, 'Account menu']) {
      expect(screen.getByRole('button', { name }).classList.contains('size-11')).toBe(true);
    }
  });

  it('keeps a 15rem search field beside the shrinking breadcrumb from sm up', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    const field = screen.getByRole('combobox', { name: 'Search pages and records' });
    expect(field.closest('label')?.parentElement?.classList.contains('sm:min-w-60')).toBe(true);
  });

  it('assistant button shows at every breakpoint (no hidden / lg-only classes)', () => {
    render(<OverlayProvider><AssistantProvider><TopBar user={user} /></AssistantProvider></OverlayProvider>);
    const tokens = screen.getByRole('button', { name: 'Ask FleetOps Assistant' }).className.split(/\s+/);
    expect(tokens).not.toContain('hidden');
    expect(tokens).not.toContain('lg:inline-flex');
  });
  it('assistant button toggles the docked panel and is highlighted while open', () => {
    installLocalStorageStub();
    render(<OverlayProvider><AssistantProvider><TopBar user={user} /><AssistantProbe /><OverlayProbe /></AssistantProvider></OverlayProvider>);
    const button = screen.getByRole('button', { name: 'Ask FleetOps Assistant' });
    fireEvent.click(button);
    expect(screen.getByTestId('assistant').textContent).toBe('open');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.dataset.active).toBe('true');
    // The panel is not an overlay slot: popovers are not displaced by a name.
    expect(screen.getByTestId('overlay').textContent).toBe('none');
    fireEvent.click(button);
    expect(screen.getByTestId('assistant').textContent).toBe('closed');
    expect(button.dataset.active).toBeUndefined();
  });
  it('account menu shows name, role and email', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    const menu = screen.getByRole('menu', { name: 'Account' });
    expect(menu.textContent).toContain('Mohd Eliyazar');
    expect(menu.textContent).toContain('Cce');
    expect(menu.textContent).toContain('e@x.sg');
  });
  it('account menu moves focus inside on open', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(screen.getByRole('menu', { name: 'Account' }).contains(document.activeElement)).toBe(true);
  });
  it('account menu closes on Escape and returns focus to the trigger', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] });
    try {
      render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
      const trigger = screen.getByRole('button', { name: 'Account menu' });
      fireEvent.click(trigger);
      fireEvent.keyDown(document, { key: 'Escape' });
      vi.advanceTimersToNextFrame();
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    } finally {
      vi.useRealTimers();
    }
  });
  it('Sign Out clears the theme cache and assistant history before redirecting to login', async () => {
    installLocalStorageStub();
    localStorage.setItem(historyKey('fleetops', 1), '[{"role":"user","content":"q"}]');
    localStorage.setItem(historyKey('general', 1), '[]');
    localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
    localStorage.setItem('fleetops:theme', '{"userId":1,"theme":"pink","mode":"dark"}');
    localStorage.setItem('fleetops:theme-mode', 'dark');
    let storageAtRedirect = -1;
    nav.push.mockImplementation(() => { storageAtRedirect = localStorage.length; });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"success":true}', { status: 200 })));
    try {
      render(<OverlayProvider><AssistantProvider><TopBar user={user} /></AssistantProvider></OverlayProvider>);
      fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
      fireEvent.click(screen.getByRole('menuitem', { name: /sign out/i }));
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/login'));
      expect(storageAtRedirect).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
