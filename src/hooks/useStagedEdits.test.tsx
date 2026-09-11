// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useStagedEdits } from './useStagedEdits';
import SaveBar from '@/components/ui/SaveBar';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it('keeps failed edits pending and exposes a retryable error', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const client = new QueryClient();
  const patchRow = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
  const { result } = renderHook(() => useStagedEdits({
    queryKey: ['test-edits'], patchRow, applyOptimistic: old => old, silentSuccess: true,
  }), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  act(() => result.current.stage('vehicle-1', 'remarks', 'Ready'));
  await act(() => vi.advanceTimersByTimeAsync(800));
  expect(result.current.count).toBe(1);
  expect(result.current.saving).toBe(false);
  expect(result.current.error).toMatch(/could not save/i);
  await act(() => result.current.save());
  expect(result.current.count).toBe(0);
  expect(result.current.error).toBeNull();
  expect(patchRow).toHaveBeenLastCalledWith('vehicle-1', { remarks: 'Ready' });
});

it('shows failed saving honestly and provides a retry button', () => {
  const retry = vi.fn();
  render(<SaveBar count={2} saving={false} error="Could not save 1 row. Your changes are still pending." onSave={retry} />);
  expect(screen.queryByText('Auto-saving…')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('Could not save');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledOnce();
});
