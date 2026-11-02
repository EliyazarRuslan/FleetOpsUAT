// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { useOverlay } from '@/components/providers/useOverlay';
import TopBar from './TopBar';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/fleet' }));
vi.mock('../useVisibleNav', () => ({ useVisibleNav: () => [] }));
vi.mock('../MobileNav', () => ({ default: () => null }));

afterEach(cleanup);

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
  it('assistant button is hidden below lg (tailwind-merge keeps hidden lg:inline-flex)', () => {
    render(<OverlayProvider><TopBar user={user} /></OverlayProvider>);
    const tokens = screen.getByRole('button', { name: 'Ask FleetOps Assistant' }).className.split(/\s+/);
    expect(tokens).toContain('hidden');
    expect(tokens).toContain('lg:inline-flex');
    expect(tokens).not.toContain('inline-flex');
  });
  it('assistant button toggles the chat overlay', () => {
    render(<OverlayProvider><TopBar user={user} /><OverlayProbe /></OverlayProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Ask FleetOps Assistant' }));
    expect(screen.getByTestId('overlay').textContent).toBe('chat');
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
});
