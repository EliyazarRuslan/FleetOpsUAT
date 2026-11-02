// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import DashboardShell from './DashboardShell';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/fleet' }));
vi.mock('./Sidebar', () => ({ default: () => <nav aria-label="Sidebar" /> }));
vi.mock('./AccessGuard', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('./useVisibleNav', () => ({ useVisibleNav: () => [] }));
vi.mock('./MobileNav', () => ({ default: () => null }));
vi.mock('@/components/providers/SocketListener', () => ({ default: () => null }));

const user = { id: 1, email: 'e@x.sg', full_name: 'Mohd Eliyazar', role: 'cce' as const, roles: ['cce' as const] };

function setDesktop(matches: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
}

const renderShell = () => render(<DashboardShell user={user}><p>Page content</p></DashboardShell>);
const toggle = () => fireEvent.click(screen.getByRole('button', { name: 'Ask FleetOps Assistant' }));

beforeEach(() => {
  installLocalStorageStub();
  setDesktop(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DashboardShell assistant layout', () => {
  it('docks the panel beside <main> in the same flex row, so main shrinks', () => {
    renderShell();
    const main = screen.getByRole('main');
    expect(main.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex-1', 'min-w-0']));
    toggle();
    const panel = screen.getByRole('complementary', { name: 'FleetOps Assistant' });
    expect(panel.parentElement).toBe(main.parentElement);
    expect(main.nextElementSibling).toBe(panel);
    expect(main.parentElement?.className.split(/\s+/)).toContain('flex');
    expect(panel.className.split(/\s+/)).toEqual(expect.arrayContaining(['shrink-0', 'w-[var(--assistant-panel-width)]']));
    expect(panel.className).not.toMatch(/\bfixed\b/);
    expect(document.querySelector('[data-assistant="docked"]')).toBeTruthy();
    // Page stays usable: the content is still there and not inert.
    expect(screen.getByText('Page content').closest('[inert]')).toBeNull();
  });

  it('marks the shell undocked when the panel is closed', () => {
    renderShell();
    expect(document.querySelector('[data-assistant="docked"]')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'FleetOps Assistant' })).toBeNull();
  });

  it('uses the full-screen sheet below lg and does not mark the shell docked', () => {
    setDesktop(false);
    renderShell();
    toggle();
    expect(screen.getByRole('dialog', { name: 'FleetOps Assistant' })).toBeTruthy();
    expect(document.querySelector('[data-assistant="docked"]')).toBeNull();
  });

  it('has no floating chat bubble trigger at any size', () => {
    for (const desktop of [true, false]) {
      setDesktop(desktop);
      renderShell();
      expect(screen.queryByRole('button', { name: /open assistant|close assistant/i })).toBeNull();
      expect(screen.getAllByRole('button', { name: 'Ask FleetOps Assistant' })).toHaveLength(1);
      cleanup();
    }
  });

  it('keeps the panel open across navigation (state lives in the shell)', () => {
    const { rerender } = renderShell();
    toggle();
    rerender(<DashboardShell user={user}><p>Another page</p></DashboardShell>);
    expect(screen.getByText('Another page')).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'FleetOps Assistant' })).toBeTruthy();
  });
});
