// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { getSocketStatus, setSocketStatus, useSocketStatus } from './useSocketStatus';

afterEach(() => setSocketStatus('connecting'));

describe('socket status store', () => {
  it('starts as connecting', () => {
    expect(getSocketStatus()).toBe('connecting');
  });
  it('notifies subscribers on change', () => {
    const { result } = renderHook(() => useSocketStatus());
    expect(result.current).toBe('connecting');
    act(() => setSocketStatus('connected'));
    expect(result.current).toBe('connected');
    act(() => setSocketStatus('reconnecting'));
    expect(result.current).toBe('reconnecting');
  });
});
