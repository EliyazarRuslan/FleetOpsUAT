// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import FormNotices from './FormNotices';

afterEach(cleanup);

const base = { prefillError: '', scopeSubmitted: false, reviewMode: false };

describe('FormNotices — mileage refused on a queued replay', () => {
  it('shows the persistent notice as a status banner', () => {
    const notice = 'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.';
    render(<FormNotices {...base} mileageNotice={notice} />);
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Current Mileage not accepted');
    expect(banner).toHaveTextContent(notice);
  });

  it('shows nothing without one', () => {
    render(<FormNotices {...base} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
