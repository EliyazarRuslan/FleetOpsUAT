/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModeChoice } from './RentalPicker';

afterEach(cleanup);

describe('ModeChoice — hand-out vs receive-back', () => {
  it('labels hand-out and receive-back in words, not just arrows', () => {
    const onOut = vi.fn();
    render(
      <>
        <ModeChoice mode="check-out" primary onClick={onOut} />
        <ModeChoice mode="check-in" onClick={vi.fn()} />
      </>,
    );
    expect(screen.getByRole('button', { name: /Hand out to customer.*Vehicle leaves with the customer/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Receive back from customer.*Vehicle returns from the customer/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Hand out/ }));
    expect(onOut).toHaveBeenCalledTimes(1);
  });
});
