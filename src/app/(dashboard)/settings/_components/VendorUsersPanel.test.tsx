// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import VendorUsersPanel from './VendorUsersPanel';
import { vendorUserStatus, type VendorUser } from './vendorUsers.helpers';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const FUTURE = new Date(Date.now() + 10 * 60_000).toISOString();
const USERS: VendorUser[] = [
  { id: 'u1', username: 'amy@ace.sg', displayName: 'Amy', email: null, active: true, mustChangePassword: false, lastLoginAt: '2026-10-18T02:00:00.000Z', lockedUntil: null },
  { id: 'u2', username: 'ben@ace.sg', displayName: 'Ben', email: null, active: true, mustChangePassword: true, lastLoginAt: null, lockedUntil: null },
  { id: 'u3', username: 'cat@ace.sg', displayName: 'Cat', email: null, active: false, mustChangePassword: false, lastLoginAt: null, lockedUntil: null },
  { id: 'u4', username: 'dan@ace.sg', displayName: 'Dan', email: null, active: true, mustChangePassword: false, lastLoginAt: null, lockedUntil: FUTURE },
];

type Handler = (url: string, init?: RequestInit) => unknown;

function stubFetch(handler: Handler) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') return { ok: true, json: async () => ({ success: true, data: USERS }) };
    return { ok: true, json: async () => ({ success: true, data: handler(url, init) }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <VendorUsersPanel vendor={{ id: 'vnd_1', name: 'Ace Motors' }} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('vendorUserStatus', () => {
  it('orders Inactive → Locked → Must change → Active', () => {
    expect(vendorUserStatus(USERS[2]).label).toBe('Inactive');
    expect(vendorUserStatus(USERS[3]).label).toMatch(/^Locked until \d{2}:\d{2}$/);
    expect(vendorUserStatus(USERS[1]).label).toBe('Must change password');
    expect(vendorUserStatus(USERS[0]).label).toBe('Active');
    expect(vendorUserStatus({ ...USERS[3], lockedUntil: '2020-01-01T00:00:00Z' }).label).toBe('Active');
  });
});

describe('VendorUsersPanel', () => {
  it('lists users with their status badges', async () => {
    stubFetch(() => ({}));
    renderPanel();
    await screen.findByText('Amy');
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('Must change password')).toBeTruthy();
    expect(screen.getByText('Inactive')).toBeTruthy();
    expect(screen.getByText(/^Locked until/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Activate Cat' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Deactivate Amy' })).toBeTruthy();
  });

  it('validates the add form before posting', async () => {
    const fetchMock = stubFetch(() => ({}));
    renderPanel();
    await screen.findByText('Amy');
    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));
    expect(await screen.findByText('Enter the vendor’s email address')).toBeTruthy();
    expect(screen.getByText('At least 2 characters')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('shows the temp password once after create and clears it on dismiss', async () => {
    const fetchMock = stubFetch(() => ({ user: { ...USERS[1], id: 'u9', username: 'eve@ace.sg', displayName: 'Eve' }, tempPassword: 'Xy7_temp-Pass99' }));
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    renderPanel();
    await screen.findByText('Amy');
    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'eve@ace.sg' } });
    fireEvent.change(screen.getByLabelText(/Display name/), { target: { value: 'Eve' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add user' }));

    const box = await screen.findByRole('region', { name: 'Temporary password' });
    expect(within(box).getByTestId('temp-password').textContent).toBe('Xy7_temp-Pass99');
    await waitFor(() => expect(document.activeElement).toBe(box));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/settings/vendors/vnd_1/users');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ username: 'eve@ace.sg', displayName: 'Eve', email: null });

    fireEvent.click(within(box).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Xy7_temp-Pass99'));
    expect(await within(box).findByRole('button', { name: 'Copied' })).toBeTruthy();

    fireEvent.click(within(box).getByRole('button', { name: /given it to the vendor/ }));
    expect(screen.queryByRole('region', { name: 'Temporary password' })).toBeNull();
    expect(screen.queryByText('Xy7_temp-Pass99')).toBeNull();
  });

  it('reset asks for confirmation, then shows the new temp password', async () => {
    const fetchMock = stubFetch(() => ({ tempPassword: 'New-Temp_Pass42' }));
    renderPanel();
    await screen.findByText('Amy');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password for Amy' }));
    expect(await screen.findByText('Reset password · Amy')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    const box = await screen.findByRole('region', { name: 'Temporary password' });
    expect(within(box).getByTestId('temp-password').textContent).toBe('New-Temp_Pass42');
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')!;
    expect(patch[0]).toBe('/api/settings/vendors/vnd_1/users/u1');
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ action: 'reset' });
  });
});
