// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useFreshJobs', () => ({ useFreshRegistry: () => () => false, glowClass: () => '' }));

import RentalLanesSection from './RentalLanesSection';

afterEach(cleanup);

const job = (id: string, plate: string, repl: string | null = null) => ({
  id, vehicleNumber: plate, company: 'ACME', jobScope: 'Rental', status: 'PENDING', jobPic: null, replacementVehicle: repl,
});

describe('RentalLanesSection', () => {
  it('shows the three lanes under one section with counts and lane pills', () => {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    render(
      <QueryClientProvider client={client}><RentalLanesSection
        lanes={[
          { key: 'OPEN_RENTAL', label: 'Open Rental', jobs: [job('a', 'SLX7639T')] },
          { key: 'CLOSE_RENTAL', label: 'Close Rental', jobs: [job('b', 'SMN1111A', 'GBJ5048D')] },
          { key: 'SAFEKEEPING', label: 'Safekeeping Vehicle', jobs: [] },
        ]}
        renderAction={() => null}
      /></QueryClientProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Open / Close Rental' })).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy(); // section total
    const open = document.getElementById('backlog-lane-open-rental')!;
    expect(within(open).getByText('SLX7639T')).toBeTruthy();
    expect(within(open).getAllByText('Open Rental').length).toBeGreaterThan(0);
    const close = document.getElementById('backlog-lane-close-rental')!;
    expect(within(close).getByText('SMN1111A')).toBeTruthy();
    expect(within(close).getByText('Close Rental')).toBeTruthy(); // lane header
    expect(within(close).getByText('Close rental')).toBeTruthy(); // sentence-case status pill
    expect(screen.getByText('No safekeeping vehicle jobs')).toBeTruthy();
    // KPI jump target.
    expect(document.getElementById('backlog-open-rental')).toBeTruthy();
  });
});
