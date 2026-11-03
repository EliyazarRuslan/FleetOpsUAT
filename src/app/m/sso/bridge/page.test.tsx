/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SsoBridgePage from './page';

// Stable identities, like the real router / auth context (the effect depends on them).
const { router, auth, replaceMock, setSessionMock } = vi.hoisted(() => {
  const replace = vi.fn();
  const setSession = vi.fn();
  return { router: { replace }, auth: { setSession }, replaceMock: replace, setSessionMock: setSession };
});
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => auth }));

const setTokenMock = vi.fn();
vi.mock('@/lib/mobile/client', () => ({ setMobileToken: (t: string) => setTokenMock(t) }));

const fetchMock = vi.fn();

function jsonResponse(ok: boolean, body: unknown) {
  return { ok, json: () => Promise.resolve(body) };
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('SSO bridge — human status and retry', () => {
  it('says it is finishing sign-in while the exchange runs', () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    render(<SsoBridgePage />);
    expect(screen.getByText('Finishing sign-in…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('shows a retry and the password fallback when the exchange fails, and retries the same exchange', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(false, { error: 'nope' }));
    render(<SsoBridgePage />);

    expect(await screen.findByText('Sign-in did not finish')).toBeInTheDocument();
    expect(screen.getByText('Microsoft sign-in could not complete. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in with email instead' })).toHaveAttribute('href', '/m/login');

    const session = { token: 'jwt', user: { id: 'u1' } };
    fetchMock.mockResolvedValueOnce(jsonResponse(true, { success: true, data: session }));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/m/assignments'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/mobile/auth/from-web', { credentials: 'same-origin' });
    expect(setTokenMock).toHaveBeenCalledWith('jwt');
    expect(setSessionMock).toHaveBeenCalledWith(session);
  });
});
