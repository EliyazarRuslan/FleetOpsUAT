/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GuideModule } from '../_content/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/guide',
}));

const mod = vi.hoisted(() => (slug: string, href: string, title: string, group: GuideModule['group']): GuideModule => ({
  slug, href, title, group, purpose: '', whoUsesIt: '', tour: [], recipes: [], terms: [], watchOut: [],
}));
vi.mock('../_content/registry', () => ({
  GUIDE_MODULES: [
    mod('incentives', '/incentives', 'Incentives', 'finance'),
    mod('settings', '/settings', 'Settings', 'admin'),
  ],
}));

import GuideShell from './GuideShell';
import { GuideAccessProvider } from './useGuideAccess';

const renderShell = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GuideAccessProvider user={{ full_name: 'Test Reader', roles: ['finance'] }}>
        <GuideShell><p>body</p></GuideShell>
      </GuideAccessProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GuideShell', () => {
  it('lists only the modules the role can see, and reveals the rest with Show all', async () => {
    renderShell();
    expect(screen.getAllByText('Incentives').length).toBeGreaterThan(0);
    expect(screen.queryByText('Settings')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: /show all/i }));
    await waitFor(() => expect(screen.getAllByText('Settings').length).toBeGreaterThan(0));
  });

  it('keeps rendering when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    renderShell();
    expect(screen.getByText('body')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: /show all/i }));
    expect(screen.getByRole('switch', { name: /show all/i })).toHaveAttribute('aria-checked', 'true');
  });

  it('shows the fixed pages and the header links', () => {
    renderShell();
    expect(screen.getAllByText('Welcome').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /print/i })).toHaveAttribute('href', '/guide/print');
    expect(screen.getByRole('link', { name: /back to fleetops/i })).toHaveAttribute('href', '/');
  });
});
