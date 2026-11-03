/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import VendorHeader from './VendorHeader';
import { ANON, renderWithVendorClient, stubVendorFetch } from './testUtils';

const { router } = vi.hoisted(() => ({ router: { replace: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
});

const ME = { displayName: 'Ali Tan', username: 'ali@shop.sg', mustChangePassword: false, vendorName: 'Ali Motors' };

describe('vendor header', () => {
  it('renders nothing for an anonymous visitor', async () => {
    const fetchFn = stubVendorFetch({ 'GET /api/vendor/auth/me': ANON });
    renderWithVendorClient(<VendorHeader />);
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
  });

  it('shows the workshop name and signs out to /v/login', async () => {
    stubVendorFetch({
      'GET /api/vendor/auth/me': { status: 200, body: { success: true, data: ME } },
      'POST /api/vendor/auth/logout': { status: 200, body: { success: true } },
    });
    renderWithVendorClient(<VendorHeader />);
    expect(await screen.findByText('Ali Motors')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sign out/ }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v/login'));
  });
});
