/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import LoginForm from './LoginForm';
import { ANON, renderWithVendorClient, stubVendorFetch } from './testUtils';

const { router } = vi.hoisted(() => ({ router: { replace: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
});

const ME = { displayName: 'Ali', username: 'ali@shop.sg', mustChangePassword: false, vendorName: 'Ali Motors' };

function fillAndSubmit() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' ali@shop.sg ' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-pass' } });
  fireEvent.click(screen.getByRole('button', { name: /Sign in/ }));
}

describe('vendor login', () => {
  it('has username / current-password autocomplete and gates submit until both are typed', () => {
    stubVendorFetch({ 'GET /api/vendor/auth/me': ANON });
    renderWithVendorClient(<LoginForm />);
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('button', { name: /Sign in/ })).toBeDisabled();
  });

  it('toggles password visibility with aria-pressed', () => {
    stubVendorFetch({ 'GET /api/vendor/auth/me': ANON });
    renderWithVendorClient(<LoginForm />);
    const input = screen.getByLabelText('Password');
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(input).toHaveAttribute('type', 'password');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the server generic text on 401 and does not redirect', async () => {
    stubVendorFetch({
      'GET /api/vendor/auth/me': ANON,
      'POST /api/vendor/auth/login': { status: 401, body: { success: false, error: 'Invalid username or password' } },
    });
    renderWithVendorClient(<LoginForm />);
    fillAndSubmit();
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('shows the unlock time on 423', async () => {
    stubVendorFetch({
      'GET /api/vendor/auth/me': ANON,
      'POST /api/vendor/auth/login': { status: 423, body: { success: false, error: 'Account locked — try again after 14:05' } },
    });
    renderWithVendorClient(<LoginForm />);
    fillAndSubmit();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Account locked — try again after 14:05'));
  });

  it('phrases 429 from Retry-After in minutes', async () => {
    stubVendorFetch({
      'GET /api/vendor/auth/me': ANON,
      'POST /api/vendor/auth/login': {
        status: 429,
        body: { success: false, error: 'Too many login attempts. Try again later.' },
        headers: { 'Retry-After': '540' },
      },
    });
    renderWithVendorClient(<LoginForm />);
    fillAndSubmit();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts — try again in 9 min'));
  });

  it('sends the trimmed username and goes to /v on success', async () => {
    const fetchFn = stubVendorFetch({
      'GET /api/vendor/auth/me': [ANON, { status: 200, body: { success: true, data: ME } }],
      'POST /api/vendor/auth/login': { status: 200, body: { success: true, data: { displayName: 'Ali', mustChangePassword: false } } },
    });
    renderWithVendorClient(<LoginForm />);
    fillAndSubmit();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v'));
    const login = fetchFn.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(login?.[1]?.body))).toEqual({ username: 'ali@shop.sg', password: 'secret-pass' });
  });

  it('goes to /v/password when the password must change', async () => {
    stubVendorFetch({
      'GET /api/vendor/auth/me': ANON,
      'POST /api/vendor/auth/login': { status: 200, body: { success: true, data: { displayName: 'Ali', mustChangePassword: true } } },
    });
    renderWithVendorClient(<LoginForm />);
    fillAndSubmit();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v/password'));
  });

  it('redirects an already signed-in vendor to /v', async () => {
    stubVendorFetch({ 'GET /api/vendor/auth/me': { status: 200, body: { success: true, data: ME } } });
    renderWithVendorClient(<LoginForm />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v'));
  });
});
