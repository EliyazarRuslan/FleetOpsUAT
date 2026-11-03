// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import WorkshopVendorsSection from './WorkshopVendorsSection';
import { canManageVendorLogins } from './vendorLoginAccess';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('canManageVendorLogins', () => {
  it('super_admin always', () => {
    expect(canManageVendorLogins(undefined, ['super_admin'])).toBe(true);
  });
  it('v2 mode follows the action list', () => {
    expect(canManageVendorLogins(['vendors:manage-users'], ['ccr'])).toBe(true);
    expect(canManageVendorLogins(['check-in'], ['admin_team'])).toBe(false);
  });
  it('legacy mode (actions null) mirrors the route allowlist', () => {
    expect(canManageVendorLogins(null, ['admin_team'])).toBe(true);
    expect(canManageVendorLogins(null, ['ccr'])).toBe(false);
    expect(canManageVendorLogins(null, ['manager'])).toBe(false);
  });
  it('hidden while unknown', () => {
    expect(canManageVendorLogins(undefined, ['admin_team'])).toBe(false);
  });
});

describe('WorkshopVendorsSection', () => {
  it('loads workshop vendors on expand and opens the portal users drawer', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        success: true,
        data: url.startsWith('/api/vendors')
          ? [{ id: 'vnd_1', name: 'Ace Motors', contactPerson: 'Tan', phone: '6123' }]
          : [],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={qc}><WorkshopVendorsSection /></QueryClientProvider>);
    expect(fetchMock).not.toHaveBeenCalled();

    const details = container.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    fireEvent.click(await screen.findByRole('button', { name: 'Portal users for Ace Motors' }));
    expect(fetchMock.mock.calls[0][0]).toBe('/api/vendors?type=WORKSHOP');
    expect(await screen.findByRole('dialog', { name: 'Portal users · Ace Motors' })).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/workshop/vendors/vnd_1/users')).toBe(true);
  });
});
