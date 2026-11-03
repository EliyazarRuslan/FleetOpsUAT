import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('next/server', async (o) => ({ ...(await o<typeof import('next/server')>()), connection: vi.fn(async () => {}) }));
vi.mock('./_lib/VendorQueryProvider', () => ({ default: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('./_components/VendorHeader', () => ({ default: () => <header>header</header> }));
vi.mock('@/components/ui/Toast', () => ({ default: () => null }));

import VendorLayout from './layout';

afterEach(() => vi.unstubAllEnvs());

describe('vendor layout kill switch', () => {
  it('portal off → only the unavailable notice; children never render', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '0');
    const html = renderToStaticMarkup(await VendorLayout({ children: <p>secret job list</p> }));
    expect(html).toContain('The vendor portal is not available');
    expect(html).not.toContain('secret job list');
    expect(html).not.toContain('header');
  });
  it('portal on → the normal shell with children', async () => {
    vi.stubEnv('VENDOR_PORTAL_ENABLED', '1');
    const html = renderToStaticMarkup(await VendorLayout({ children: <p>job list</p> }));
    expect(html).toContain('job list');
    expect(html).not.toContain('not available');
  });
});
