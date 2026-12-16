/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

import { installLocalStorageStub } from '@/lib/offline/testing/localStorageStub';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/guide',
}));
vi.mock('./GuideShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import GuideRoot from './GuideRoot';
import { WelcomeHero } from './Welcome';

beforeEach(() => { installLocalStorageStub(); });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GuideRoot', () => {
  it('retains the mode-only loading screen without a dashboard boot script', () => {
    localStorage.setItem('fleetops:theme', JSON.stringify({ theme: 'vault', mode: 'dark' }));
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { container } = render(<GuideRoot>Guide</GuideRoot>);
    expect(container.querySelector('script')).toBeNull();
    expect(document.documentElement.dataset.mode).toBe('dark');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
  it('does not crash when /api/auth/me has no full_name', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ success: true, data: url === '/api/auth/me' ? { full_name: null, role: 'finance', roles: ['finance'] } : [] }),
    })));
    render(<GuideRoot><WelcomeHero /></GuideRoot>);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Welcome to FleetOps.');
  });
});
