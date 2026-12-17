// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import JobStatusPill from './JobStatusPill';

afterEach(cleanup);

describe('JobStatusPill', () => {
  it('shows the job status while there is no invoice', () => {
    render(<JobStatusPill kind="COMPLETED" label="Completed" />);
    expect(screen.getByText(/^Completed$/i)).toBeTruthy();
  });

  it('moves a Completed job on to Invoice Created, then Invoice Billed', () => {
    const { rerender } = render(<JobStatusPill kind="COMPLETED" label="Completed" invoice="created" />);
    expect(screen.getByText(/^Invoice created$/i).closest('span')?.className).toContain('--status-violet-bg');
    expect(screen.queryByText(/^Completed$/i)).toBeNull();
    rerender(<JobStatusPill kind="COMPLETED" label="Completed" invoice="billed" />);
    expect(screen.getByText(/^Invoice billed$/i)).toBeTruthy();
  });

  it('leaves an open job as it is, even with an invoice', () => {
    render(<JobStatusPill kind="ASSIGNED" label="Assigned" invoice="created" />);
    expect(screen.getByText(/^Assigned$/i)).toBeTruthy();
    expect(screen.queryByText(/^Invoice created$/i)).toBeNull();
  });
});
