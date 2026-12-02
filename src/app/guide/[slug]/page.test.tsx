/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import type { Role } from '@/types/auth';
import type { GuideModule } from '../_content/types';

const notFound = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
}));
vi.mock('next/navigation', () => ({
  notFound,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/guide/settings',
}));

const fixtures = vi.hoisted(() => {
  const mod = (slug: string, href: string, title: string, group: GuideModule['group']): GuideModule => ({
    slug,
    href,
    title,
    group,
    purpose: `What ${title} is for.`,
    whoUsesIt: 'Office staff',
    tour: [],
    recipes: [{ question: `How do I use ${title}?`, steps: ['Open it.', 'Pick a row.'], tip: 'Save often.' }],
    terms: [{ term: `${title} term`, meaning: 'A word you will hear.' }],
    watchOut: [`Do not delete rows in ${title}.`],
  });
  return [mod('incentives', '/incentives', 'Incentives', 'finance'), mod('settings', '/settings', 'Settings', 'admin')];
});
vi.mock('../_content/registry', () => ({
  GUIDE_MODULES: fixtures,
  guideModule: (slug: string) => fixtures.find((m) => m.slug === slug),
}));

import ModulePage, { generateMetadata, generateStaticParams } from './page';
import { GuideAccessProvider } from '../_components/useGuideAccess';

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

const renderAs = (roles: Role[], ui: ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <GuideAccessProvider user={{ full_name: 'Test Reader', roles }}>{ui}</GuideAccessProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  notFound.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('/guide/[slug]', () => {
  it('calls notFound for an unknown slug', async () => {
    await expect(ModulePage(params('nope'))).rejects.toThrow('404');
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('builds static params from every module and titles the page after it', async () => {
    expect(generateStaticParams()).toEqual([{ slug: 'incentives' }, { slug: 'settings' }]);
    const meta = await generateMetadata(params('incentives'));
    expect(String(meta.title)).toContain('Incentives');
  });

  it('opens a module hidden from the reader with a "Not in your menu" note', async () => {
    renderAs(['finance'], await ModulePage(params('settings')));
    expect(screen.getByText(/Not in your menu/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Settings/ })).toHaveAttribute('href', '/settings');
  });

  it('shows no note for a module in the reader\'s menu, and renders recipes, terms and watch-outs', async () => {
    renderAs(['finance'], await ModulePage(params('incentives')));
    expect(screen.queryByText(/Not in your menu/)).toBeNull();
    expect(screen.getByText('How do I use Incentives?')).toBeInTheDocument();
    expect(screen.getByText('Incentives term')).toBeInTheDocument();
    expect(screen.getByText('Do not delete rows in Incentives.')).toBeInTheDocument();
  });
});
