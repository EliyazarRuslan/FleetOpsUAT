/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/guide',
}));
vi.mock('./GuideShell', () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('@/components/providers/useCachedThemeMode', () => ({ useCachedThemeMode: () => {} }));

import GuideRoot from './GuideRoot';
import { WelcomeHero } from './Welcome';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GuideRoot', () => {
  it('does not crash when /api/auth/me has no full_name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { full_name: null, role: 'finance', roles: ['finance'] } }),
    }));
    render(<GuideRoot><WelcomeHero /></GuideRoot>);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Welcome to FleetOps.');
  });
});
