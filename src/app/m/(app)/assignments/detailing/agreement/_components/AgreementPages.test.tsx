/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../../_lib/prefetchSigning', () => ({ loadPageImage: (u: string) => m.load(u) }));

import AgreementPages from './AgreementPages';

afterEach(() => {
  cleanup();
  m.load.mockReset();
  vi.restoreAllMocks();
});

const URLS = ['/p/1?v=s1'];

describe('AgreementPages', () => {
  it('a page that failed offline offers Try again, and loads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: () => 'blob:p1', revokeObjectURL: () => {} });
    m.load.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(new Blob(['x']));
    render(<AgreementPages urls={URLS} signPage={1} placement={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('img', { name: 'Agreement page 1 of 1' })).toBeInTheDocument();
  });

  it('signal coming back reloads a failed page by itself', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(URL, { createObjectURL: () => 'blob:p1', revokeObjectURL: () => {} });
    m.load.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(new Blob(['x']));
    render(<AgreementPages urls={URLS} signPage={1} placement={null} />);
    await screen.findByText('This page needs signal to open.');
    act(() => { window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(m.load).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('img', { name: 'Agreement page 1 of 1' })).toBeInTheDocument();
  });
});
