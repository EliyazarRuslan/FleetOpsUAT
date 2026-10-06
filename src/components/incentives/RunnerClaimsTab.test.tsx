/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true }) }));

import RunnerClaimsTab from './RunnerClaimsTab';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [] }) });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const lastUrl = (): string => String(fetchMock.mock.calls.at(-1)?.[0] ?? '');

describe('RunnerClaimsTab — Amended filter', () => {
  it('lists with the status filter only by default', async () => {
    render(<RunnerClaimsTab />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(lastUrl()).toBe('/api/runner/submissions?status=PENDING');
  });

  it('toggling the Amended chip adds amended=1 to the list query and removes it again', async () => {
    render(<RunnerClaimsTab />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const chip = screen.getByRole('button', { name: /amended/i });
    expect(chip).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(chip);
    await waitFor(() => expect(lastUrl()).toContain('amended=1'));
    expect(lastUrl()).toContain('status=PENDING');
    expect(chip).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(chip);
    await waitFor(() => expect(lastUrl()).not.toContain('amended=1'));
  });
});
