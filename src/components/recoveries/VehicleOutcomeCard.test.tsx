// @vitest-environment jsdom
import { afterEach, describe, it, expect } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import VehicleOutcomeCard from './VehicleOutcomeCard';

afterEach(cleanup);

describe('VehicleOutcomeCard', () => {
  it('shows the outcome, destination and who recorded it', () => {
    render(
      <VehicleOutcomeCard
        outcome={{ outcome: 'WORKSHOP', destination: 'MV Changi', inferred: false, outsourceType: null }}
        recordedBy="Mohammad Farhan"
        recordedAt="2026-10-13T10:30:00"
      />,
    );
    const card = screen.getByRole('region', { name: 'Vehicle outcome' });
    expect(card.textContent).toContain('Sent to workshop');
    expect(card.textContent).toContain('MV Changi');
    expect(card.textContent).toContain('by Mohammad Farhan');
  });

  it('says when the outcome was inferred rather than recorded', () => {
    render(<VehicleOutcomeCard outcome={{ outcome: 'OUTSOURCED', destination: 'ABC Towing', inferred: true, outsourceType: null }} />);
    expect(screen.getByRole('region', { name: 'Vehicle outcome' }).textContent).toMatch(/Inferred from the tow vendor/);
  });

  it('explains a missing outcome instead of hiding the section', () => {
    render(<VehicleOutcomeCard outcome={null} />);
    expect(screen.getByRole('region', { name: 'Vehicle outcome' }).textContent).toMatch(/Not recorded/);
  });
});
