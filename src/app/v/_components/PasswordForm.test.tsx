/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PasswordForm from './PasswordForm';
import { ANON, renderWithVendorClient, stubVendorFetch, type Route } from './testUtils';

const { router, toastSuccess } = vi.hoisted(() => ({ router: { replace: vi.fn() }, toastSuccess: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/components/ui/Toast', () => ({ toast: { success: toastSuccess, error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.replace.mockReset();
  toastSuccess.mockReset();
});

const MUST_CHANGE: Route = {
  status: 200,
  body: { success: true, data: { displayName: 'Ali', username: 'alimotors@shop.sg', mustChangePassword: true, vendorName: 'Ali Motors' } },
};

const GOOD = 'harbour lights at dusk';

async function renderForm(extra: Record<string, Route | Route[]> = {}) {
  const fetchFn = stubVendorFetch({ 'GET /api/vendor/auth/me': MUST_CHANGE, ...extra });
  renderWithVendorClient(<PasswordForm />);
  await screen.findByRole('heading', { name: 'Choose your own password' });
  return fetchFn;
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const rule = (name: RegExp) => screen.getByText(name).closest('li') as HTMLElement;
const submit = () => screen.getByRole('button', { name: /Save new password/ });

describe('vendor password change', () => {
  it('updates the rule checklist live as the vendor types', async () => {
    await renderForm();
    expect(rule(/At least 12 characters/)).toHaveAttribute('data-met', 'false');

    type('New password', 'alimotors-is-great');
    expect(rule(/At least 12 characters/)).toHaveAttribute('data-met', 'true');
    expect(rule(/Does not contain your username/)).toHaveAttribute('data-met', 'false');
    expect(within(rule(/Does not contain your username/)).getByText('Not yet:')).toBeInTheDocument();

    type('New password', GOOD);
    expect(rule(/Does not contain your username/)).toHaveAttribute('data-met', 'true');
    expect(rule(/Both new passwords match/)).toHaveAttribute('data-met', 'false');
    type('Confirm new password', GOOD);
    expect(rule(/Both new passwords match/)).toHaveAttribute('data-met', 'true');
  });

  it('enables submit only when every rule passes and the current password is typed', async () => {
    await renderForm();
    type('New password', GOOD);
    type('Confirm new password', GOOD);
    expect(submit()).toBeDisabled();
    type('Temporary password', 'Temp-pass-001');
    expect(submit()).toBeEnabled();
    type('Confirm new password', `${GOOD}!`);
    expect(submit()).toBeDisabled();
  });

  it('renders the server problems', async () => {
    await renderForm({
      'POST /api/vendor/auth/password': {
        status: 400,
        body: { success: false, error: 'Password does not meet the rules', problems: ['Too common — choose another'] },
      },
    });
    type('Temporary password', 'Temp-pass-001');
    type('New password', GOOD);
    type('Confirm new password', GOOD);
    fireEvent.click(submit());
    const alert = await screen.findByText('Password does not meet the rules');
    expect(alert.closest('[role="alert"]')).toHaveTextContent('Too common — choose another');
  });

  it('toasts and goes to /v on success, sending an Idempotency-Key', async () => {
    const fetchFn = await renderForm({ 'POST /api/vendor/auth/password': { status: 200, body: { success: true } } });
    type('Temporary password', 'Temp-pass-001');
    type('New password', GOOD);
    type('Confirm new password', GOOD);
    fireEvent.click(submit());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v'));
    expect(toastSuccess).toHaveBeenCalled();
    const post = fetchFn.mock.calls.find(([, init]) => init?.method === 'POST');
    const headers = post?.[1]?.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ current: 'Temp-pass-001', next: GOOD });
  });

  it('sends an anonymous visitor to sign in', async () => {
    stubVendorFetch({ 'GET /api/vendor/auth/me': ANON });
    renderWithVendorClient(<PasswordForm />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v/login'));
  });
});
