// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { useOverlay } from '@/components/providers/useOverlay';
import { AssistantProvider } from '@/components/assistant/AssistantProvider';
import { useAssistant } from '@/components/assistant/useAssistant';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { ASSISTANT_OPEN_KEY, historyKey } from '@/components/assistant/assistantTabs';
import TopBar from './TopBar';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => '/fleet' }));
vi.mock('../useVisibleNav', () => ({ useVisibleNav: () => [] }));
vi.mock('../MobileNav', () => ({ default: () => null }));

afterEach(cleanup);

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
  it('Sign Out clears the assistant history before redirecting to login', async () => {
    installLocalStorageStub();
    localStorage.setItem(historyKey('fleetops', 1), '[{"role":"user","content":"q"}]');
    localStorage.setItem(historyKey('general', 1), '[]');
    localStorage.setItem(ASSISTANT_OPEN_KEY, '1');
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
