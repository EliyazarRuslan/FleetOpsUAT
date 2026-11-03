/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MobileLoginPage from './page';

const { router, auth } = vi.hoisted(() => ({
  router: { replace: vi.fn() },
  auth: { login: vi.fn(), isAuthenticated: false, loading: false },
}));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => auth }));

afterEach(cleanup);

describe('mobile login', () => {
  it('shows the real Goldbell logo, password sign-in and the Microsoft fallback', () => {
    render(<MobileLoginPage />);
    expect(screen.getByAltText('Goldbell logo')).toHaveAttribute('src', expect.stringContaining('goldbell-group-logo.svg'));
    expect(screen.getByRole('heading', { name: 'FleetOps Mobile' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign in with Microsoft/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();
  });
});
