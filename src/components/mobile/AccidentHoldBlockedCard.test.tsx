// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AccidentHoldBlockedCard from './AccidentHoldBlockedCard';

afterEach(cleanup);

describe('AccidentHoldBlockedCard', () => {
  it('renders nothing without a block', () => {
    const { container } = render(<AccidentHoldBlockedCard message={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('announces the block with the incident and the office as the next step', () => {
    render(<AccidentHoldBlockedCard message="SBA1A is on accident hold: case ACC-2026-00001 is Towed. Ask the office to clear the case or release the vehicle." />);
    const card = screen.getByRole('alert');
    expect(card.textContent).toContain('Vehicle on accident hold');
    expect(card.textContent).toContain('ACC-2026-00001');
    expect(card.textContent).toContain('Do not hand this vehicle out');
  });
});
