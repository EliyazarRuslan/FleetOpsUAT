// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ToastContainer, { toast } from '@/components/ui/Toast';
import SaveBar from '@/components/ui/SaveBar';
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
  it('marks <main> as dashboard-main and keeps its static + padding classes', () => {
    renderShell();
    expect(screen.getByRole('main').className.split(/\s+/)).toEqual(
      expect.arrayContaining(['dashboard-main', 'csp-static-ea8b74a9ced0', 'p-4', 'sm:p-6']),
    );
  });

  it('makes <main> the containing block, so hidden file inputs (sr-only) scroll with it, never the window', () => {
    renderShell();
    expect(screen.getByRole('main').className.split(/\s+/)).toContain('relative');
  });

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

const DOCK_OFFSET = 'group-data-[assistant=docked]/shell:right-[calc(var(--assistant-panel-width)+1rem)]';

describe('fixed bottom/top-right UI steps clear of the docked panel', () => {
  it('SaveBar (L6): sits inside the group/shell root marked docked and carries the offset class', () => {
    render(<DashboardShell user={user}><SaveBar count={2} saving={false} /></DashboardShell>);
    toggle();
    const bar = screen.getByText('Auto-saving…').closest('[role="status"]') as HTMLElement;
    expect(bar.className.split(/\s+/)).toContain(DOCK_OFFSET);
    const root = bar.closest('.group\\/shell');
    expect(root?.getAttribute('data-assistant')).toBe('docked');
  });

  it('Toasts (L4): body carries data-assistant=docked only while docked, and the region opts into the offset', async () => {
    render(<><DashboardShell user={user}><p>page</p></DashboardShell><ToastContainer /></>);
    expect(document.body.dataset.assistant).toBeUndefined();
    toggle();
    expect(document.body.dataset.assistant).toBe('docked');
    act(() => { toast.success('Saved'); });
    const region = await screen.findByLabelText('Notifications');
    expect(region.classList.contains('toast-region')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Minimize assistant' }));
    expect(document.body.dataset.assistant).toBeUndefined();
  });

  it('Toasts (L4): the sheet below lg never marks the body docked, and unmount cleans up', () => {
    setDesktop(false);
    renderShell();
    toggle();
    expect(document.body.dataset.assistant).toBeUndefined();
    cleanup();
    localStorage.clear();
    setDesktop(true);
    const second = renderShell();
    toggle();
    expect(document.body.dataset.assistant).toBe('docked');
    second.unmount();
    expect(document.body.dataset.assistant).toBeUndefined();
  });

  it('Toasts (L4): globals.css moves the toast region left of the docked panel', () => {
    const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\s+/g, ' ');
    expect(css).toContain("body[data-assistant='docked'] .toast-region { right: calc(var(--assistant-panel-width) + 1rem); }");
  });
});
