/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Role } from '@/types/auth';
import type { GuideModule } from './_content/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/guide',
}));

const fixtures = vi.hoisted(() => {
  const mod = (slug: string, href: string, title: string, group: GuideModule['group']): GuideModule => ({
    slug, href, title, group, purpose: `What ${title} is for.`, whoUsesIt: '', tour: [], recipes: [], terms: [], watchOut: [],
  });
  return [
    mod('workshop', '/workshop', 'Workshop', 'today'),
    mod('incentives', '/incentives', 'Incentives', 'finance'),
    mod('settings', '/settings', 'Settings', 'admin'),
  ];
});
vi.mock('./_content/registry', () => ({
  GUIDE_MODULES: fixtures,
  guideModule: (slug: string) => fixtures.find((m) => m.slug === slug),
}));

import WelcomePage from './page';
import { GuideAccessProvider } from './_components/useGuideAccess';

const renderAs = (roles: Role[], fullName = 'Priya Raman') => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GuideAccessProvider user={{ full_name: fullName, roles }}>
        <WelcomePage />
      </GuideAccessProvider>
    </QueryClientProvider>,
  );
};

const firstDay = () => screen.getByRole('region', { name: /your first day/i });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Welcome page', () => {
  it('greets the reader by first name', () => {
    renderAs(['finance']);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Welcome to FleetOps, Priya');
  });

  it('greets without a name when the account has none', () => {
    renderAs(['finance'], '');
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent('Welcome to FleetOps.');
    expect(h1).not.toHaveTextContent('there');
  });

  it('lists the finance reader\'s modules under "Your first day"', () => {
    renderAs(['finance']);
    const day = firstDay();
    expect(within(day).getByRole('link', { name: /Incentives/ })).toHaveAttribute('href', '/guide/incentives');
    expect(within(day).queryByRole('link', { name: /Settings/ })).toBeNull();
  });

  it('offers the Show all shortcut when the reader sees only one or two modules', () => {
    renderAs(['finance']);
    expect(within(firstDay()).getAllByRole('link')).toHaveLength(1);
    expect(within(firstDay()).getByRole('button', { name: /show all modules/i })).toBeInTheDocument();
  });

  it('offers the Show all shortcut when the reader sees no modules, and it reveals them', async () => {
    renderAs(['wash_vendor']);
    const day = firstDay();
    expect(within(day).queryAllByRole('link')).toHaveLength(0);
    fireEvent.click(within(day).getByRole('button', { name: /show all modules/i }));
    await waitFor(() => expect(within(firstDay()).getByRole('link', { name: /Settings/ })).toBeInTheDocument());
  });

  it('links every flow step to its module page', () => {
    renderAs(['finance']);
    const flow = screen.getByRole('region', { name: /how a job flows/i });
    const hrefs = within(flow).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining([
      '/guide/recoveries', '/guide/workshop', '/guide/command-center', '/guide/phone', '/guide/my-approvals', '/guide/incentives',
    ]));
  });
});
