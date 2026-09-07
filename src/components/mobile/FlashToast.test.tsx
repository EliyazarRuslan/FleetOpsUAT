/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import type { ComponentProps, ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlashMessage } from '@/lib/mobile/flash';
import FlashToast from './FlashToast';

const mockUseFlashMessage = vi.fn<() => FlashMessage | null>();

vi.mock('@/lib/mobile/flash', () => ({
  useFlashMessage: () => mockUseFlashMessage(),
}));

// next/link needs an app-router context this render tree doesn't provide —
// a plain anchor is all this component's markup actually relies on.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: ComponentProps<'a'> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  mockUseFlashMessage.mockReset();
});

afterEach(() => {
  // No global test-setup file wires @testing-library/react's auto-cleanup in
  // this repo (other tests use renderHook + manual unmount) — clean up
  // explicitly so each test starts from an empty document.
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('FlashToast', () => {
  it('renders nothing when there is no pending flash', () => {
    mockUseFlashMessage.mockReturnValue(null);
    render(<FlashToast />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('auto-hides 6 seconds after a flash appears', async () => {
    vi.useFakeTimers();
    mockUseFlashMessage.mockReturnValue({ message: '1 photo parked for Sync', tone: 'warning' });
    render(<FlashToast />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('manual Dismiss hides immediately, and the already-scheduled auto-hide is a harmless no-op', async () => {
    vi.useFakeTimers();
    const flash: FlashMessage = { message: '1 photo parked for Sync', tone: 'warning' };
    mockUseFlashMessage.mockReturnValue(flash);
    render(<FlashToast />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // The 6s timer scheduled at mount is still pending — it must not re-show
    // the toast (it re-sets the same, already-dismissed message) or warn.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(errSpy).not.toHaveBeenCalled();
  });

  it('shows a new flash after a route change even though the previous one was dismissed', () => {
    const first: FlashMessage = { message: 'first message', tone: 'warning' };
    const second: FlashMessage = { message: 'second message', tone: 'warning' };
    mockUseFlashMessage.mockReturnValue(first);
    const { rerender } = render(<FlashToast />);

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText('first message')).not.toBeInTheDocument();

    // Simulate a route change surfacing a fresh flash object.
    mockUseFlashMessage.mockReturnValue(second);
    rerender(<FlashToast />);
    expect(screen.getByText('second message')).toBeInTheDocument();
  });

  it('renders the View link to /m/sync only for the warning tone', () => {
    mockUseFlashMessage.mockReturnValue({ message: 'info message', tone: 'info' });
    const { rerender } = render(<FlashToast />);
    expect(screen.queryByRole('link', { name: /view/i })).not.toBeInTheDocument();

    mockUseFlashMessage.mockReturnValue({ message: 'warning message', tone: 'warning' });
    rerender(<FlashToast />);
    const link = screen.getByRole('link', { name: /view/i });
    expect(link).toHaveAttribute('href', '/m/sync');
  });
});
