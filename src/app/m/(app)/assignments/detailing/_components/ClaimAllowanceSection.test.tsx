// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import ClaimAllowanceSection from './ClaimAllowanceSection';
import { EMPTY_FORM } from '../_lib/formDefaults';
import type { ClaimEligibilityState } from '../_lib/claimEligibility';

afterEach(cleanup);

const ready = (allowedTier: ClaimEligibilityState['allowedTier'], reason: string | null = null): ClaimEligibilityState =>
  ({ status: 'ready', allowedTier, reason, ordinal: 6 });
const radio = (label: string) => screen.getByRole('radio', { name: new RegExp(`^\\${label}`) }) as HTMLInputElement;

describe('ClaimAllowanceSection — tier eligibility', () => {
  it('lets the CCR pick only the tier the visit qualifies for', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={set} locked={false} eligibility={ready('claim40')} />);
    expect(radio('$40').disabled).toBe(false);
    expect(radio('$25').disabled).toBe(true);
    expect(radio('$12').disabled).toBe(true);
    expect(screen.getByText('Eligible')).toBeTruthy();
    fireEvent.click(radio('$40'));
    expect(set).toHaveBeenCalledWith('claim40', true);
  });

  it('explains why nothing applies', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={ready(null, 'Unlocks from your 5th visit of the day — this is visit 2.')} />);
    expect(screen.getByText('Unlocks from your 5th visit of the day — this is visit 2.')).toBeTruthy();
    expect(radio('$12').disabled).toBe(true);
  });

  it('shows a drafted tier the visit no longer qualifies for as unticked, with the total to match', () => {
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, claim25: true, numberOfDetail: '1', totalTripAllowance: '27' }} set={vi.fn()} locked={false} eligibility={ready('claim40')} />);
    expect(radio('$25').checked).toBe(false);
    expect((screen.getByLabelText(/Total trip allowance/i) as HTMLInputElement).value).toBe('2');
  });

  it('keeps tiers locked while offline', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ status: 'offline', allowedTier: null, reason: null, ordinal: null }} />);
    expect(radio('$25').disabled).toBe(true);
    expect(screen.getByText(/need a connection/)).toBeTruthy();
  });

  it('shows a filed tier on a read-only form without the eligibility overlay', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, claim25: true }} set={set} locked
      eligibility={{ status: 'loading', allowedTier: null, reason: null, ordinal: null }} />);
    expect(radio('$25').checked).toBe(true);
    expect(set).not.toHaveBeenCalled();
    expect(screen.queryByText(/Checking/)).toBeNull();
  });
});
