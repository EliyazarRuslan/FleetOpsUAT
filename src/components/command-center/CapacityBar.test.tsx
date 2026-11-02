// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import CapacityBar from './CapacityBar';

afterEach(cleanup);

describe('compact planner capacity', () => {
  it('retains full and over-capacity meaning without the decorative seat bars', () => {
    const { rerender } = render(<CapacityBar count={9} max={9} compact />);
    expect(screen.getByLabelText('Capacity 9 of 9').textContent).toBe('9/9 · full');
    expect(screen.getByLabelText('Capacity 9 of 9').querySelector('[aria-hidden]')).toBeNull();
    rerender(<CapacityBar count={10} max={9} compact />);
    expect(screen.getByLabelText('Capacity 10 of 9').textContent).toBe('10/9 · 1 over');
  });
});
