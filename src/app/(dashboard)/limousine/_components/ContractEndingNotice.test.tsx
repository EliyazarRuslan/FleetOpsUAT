// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ContractEndingNotice from './ContractEndingNotice';

const mount = (data: unknown[], onView = vi.fn()) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data }))));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ContractEndingNotice onView={onView} /></QueryClientProvider>);
  return onView;
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('ContractEndingNotice', () => {
  it('lists contracts ending in under 2 weeks with the valid days left', async () => {
    const onView = mount([{ periodId: 'p1', accountId: 'a1', accountName: 'TEST-ACCOUNT-002', from: '2026-11-01', to: '2026-11-30', daysLeft: 5 }]);
    expect(await screen.findByRole('heading', { name: 'Master contract ending soon' })).toBeTruthy();
    const item = screen.getByText('TEST-ACCOUNT-002').closest('li')!;
    expect(item.textContent).toContain('1 Nov 2026 – 30 Nov 2026');
    expect(item.textContent).toContain('5 days left');
    fireEvent.click(screen.getByRole('button', { name: 'View Master Contracts' }));
    expect(onView).toHaveBeenCalled();
  });

  it('shows nothing when no contract is ending', async () => {
    mount([]);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
