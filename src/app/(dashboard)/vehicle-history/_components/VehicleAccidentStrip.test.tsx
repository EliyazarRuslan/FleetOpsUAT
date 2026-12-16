// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import VehicleAccidentStrip from './VehicleAccidentStrip';
import VehicleHeaderCard from './VehicleHeaderCard';

afterEach(cleanup);

const BLOCK = { incidents12m: 1, incidentsAll: 3, legacyCases: 2, downtimeDays: 41, repairCost: 1234.5, worstSeverity: 'MAJOR' as const };

describe('VehicleAccidentStrip', () => {
  it('shows the four figures and the legacy register count', () => {
    render(<VehicleAccidentStrip summary={BLOCK} />);
    const band = screen.getByRole('region', { name: 'Accidents' });
    expect(band.textContent).toContain('1 of 3');
    expect(band.textContent).toContain('41 days');
    expect(band.textContent).toContain('SGD 1,234.50');
    expect(band.textContent).toContain('Major');
    expect(band.textContent).toContain('+ 2 register cases from before incident numbers');
  });

  it('a clean vehicle reads None and hides the legacy line', () => {
    render(<VehicleAccidentStrip summary={{ ...BLOCK, incidents12m: 0, incidentsAll: 0, legacyCases: 0, downtimeDays: 0, repairCost: 0, worstSeverity: null }} />);
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.queryByText(/register case/)).toBeNull();
  });
});

describe('VehicleHeaderCard accident band', () => {
  const base = { vehicle: null, counts: {} as never, firstEventAt: null, totalEvents: 0 };

  it('absent while accident management is off (no `accidents` in the summary)', () => {
    render(<VehicleHeaderCard vehicleNumber="SBA1A" summary={base} loading={false} />);
    expect(screen.queryByRole('region', { name: 'Accidents' })).toBeNull();
  });

  it('present when the summary carries one', () => {
    render(<VehicleHeaderCard vehicleNumber="SBA1A" summary={{ ...base, accidents: BLOCK }} loading={false} />);
    expect(screen.getByRole('region', { name: 'Accidents' })).toBeTruthy();
  });
});
