// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import HoldToConfirmButton from './HoldToConfirmButton';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('deletes only after the full hold duration and cancels on early release', () => {
  vi.useFakeTimers();
  const onConfirm = vi.fn();
  render(<HoldToConfirmButton onConfirm={onConfirm} />);

  const button = screen.getByRole('button', { name: 'Hold to delete job - 3s' });
  fireEvent.pointerDown(button);
  act(() => vi.advanceTimersByTime(2999));
  expect(onConfirm).not.toHaveBeenCalled();

  fireEvent.pointerUp(button);
  act(() => vi.advanceTimersByTime(1));
  expect(onConfirm).not.toHaveBeenCalled();

  fireEvent.pointerDown(button);
  act(() => vi.advanceTimersByTime(3000));
  expect(onConfirm).toHaveBeenCalledOnce();
});
