// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';

vi.mock('./RunnerTimeline', () => ({ default: () => <div data-testid="runner-timeline" /> }));

import ScopeProgress from './ScopeProgress';

afterEach(cleanup);

describe('ScopeProgress — replacement kept by customer', () => {
  it('shows the chip with who/when on the pair that carries replacementKeptAt', () => {
    render(
      <ScopeProgress
        jobId="job-1"
        workshopScopes={[
          { workshop: 'GBS', scope: 'Servicing', seq: 1, completed: true },
          { workshop: 'GBS', scope: 'Returning of Vehicle', seq: 2, returnedAt: '2026-10-07T02:10:00.000Z', replacementKeptAt: '2026-10-07T02:10:00.000Z', replacementKeptBy: 'Ravi Kumar' },
        ]}
      />,
    );
    const chip = screen.getByText('Repl. kept by customer');
    expect(chip.getAttribute('title')).toBe('Ravi Kumar · 10:10');
    expect(chip.className).toContain('bg-[var(--status-warning-bg)]');
    expect(chip.className).toContain('text-[var(--status-warning-fg)]');
  });

  it('keeps the box classes for other pages and marks the pair list flat-unbox', () => {
    const { container } = render(<ScopeProgress jobId="job-1" workshopScopes={[{ workshop: 'GBS', scope: 'Servicing', seq: 1 }]} />);
    const list = container.querySelector('.flat-unbox');
    expect(list).toBeTruthy();
    expect(list?.classList.contains('rounded-lg')).toBe(true);
    expect(list?.classList.contains('border')).toBe(true);
  });

  it('renders no chip when no pair carries the stamp', () => {
    render(<ScopeProgress jobId="job-1" workshopScopes={[{ workshop: 'GBS', scope: 'Servicing', seq: 1, returnedAt: '2026-10-07T02:10:00.000Z' }]} />);
    expect(screen.queryByText('Repl. kept by customer')).toBeNull();
  });
});
