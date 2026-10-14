/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MobileAppError from './error';

vi.mock('@/lib/chunkErrorRecovery', () => ({
  isChunkLoadError: (e: Error) => e.name === 'ChunkLoadError',
  reloadForStaleChunks: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('mobile error boundary', () => {
  it('shows friendly copy with Try again and Back to jobs — never the raw message', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reset = vi.fn();
    const error = Object.assign(new Error('TypeError: x is undefined at foo.tsx:12'), { digest: 'abc123' });
    render(<MobileAppError error={error} reset={reset} />);

    expect(screen.getByText('This screen could not load')).toBeInTheDocument();
    expect(screen.queryByText(/x is undefined/)).not.toBeInTheDocument();
    expect(screen.getByText('Reference for the office: abc123')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to jobs' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('offers Refresh now after an app update (stale bundle)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('Loading chunk 3 failed'), { name: 'ChunkLoadError' });
    render(<MobileAppError error={error} reset={vi.fn()} />);
    expect(screen.getByText('The app was updated')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh now' })).toBeInTheDocument();
  });
});
