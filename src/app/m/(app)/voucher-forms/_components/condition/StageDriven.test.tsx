/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import StageDriven from './StageDriven';

afterEach(cleanup);

describe('StageDriven', () => {
  it('shows km driven in a status element', () => {
    render(<StageDriven earlierKm={10000} laterKm={11234} />);
    expect(screen.getByRole('status')).toHaveTextContent('Driven during service: 1,234 km');
  });
  it('warns when the later reading is lower', () => {
    render(<StageDriven earlierKm={11234} laterKm={10000} />);
    const el = screen.getByRole('status');
    expect(el).toHaveTextContent('Mileage is lower than at the earlier stage. Please re-check.');
    expect(el.className).toContain('--status-warning-fg');
  });
  it('renders nothing with a reading missing', () => {
    const { container } = render(<StageDriven earlierKm={null} laterKm={5} />);
    expect(container).toBeEmptyDOMElement();
  });
});
