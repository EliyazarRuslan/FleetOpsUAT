// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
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

describe('ClaimAllowanceSection — detail-count reason', () => {
  const select = () => screen.getByLabelText(/No\. of Detail/i) as HTMLSelectElement;
  const reasonBox = () => screen.getByLabelText(/what were the extra details/i);

  it('asks for a reason when the count goes above 1 and keeps 1 on cancel', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={set} locked={false} eligibility={ready('claim40')} />);
    fireEvent.change(select(), { target: { value: '3' } });
    expect(screen.getByRole('dialog', { name: /extra details/i })).toBeTruthy();
    expect(set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(set).not.toHaveBeenCalled();
    expect(select().value).toBe('1');
  });

  it('sets the count and the reason together on save', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={set} locked={false} eligibility={ready('claim40')} />);
    fireEvent.change(select(), { target: { value: '3' } });
    fireEvent.change(reasonBox(), { target: { value: '3 sub jobs done' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(set).toHaveBeenCalledWith('numberOfDetail', '3');
    expect(set).toHaveBeenCalledWith('detailReason', '3 sub jobs done');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('changes the count without re-asking once a reason exists, and clears it at 1', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, numberOfDetail: '3', detailReason: '3 sub jobs done' }} set={set} locked={false} eligibility={ready('claim40')} />);
    expect(screen.getByText(/3 sub jobs done/)).toBeTruthy();
    fireEvent.change(select(), { target: { value: '4' } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(set).toHaveBeenCalledWith('numberOfDetail', '4');
    expect(set).not.toHaveBeenCalledWith('detailReason', expect.anything());
    fireEvent.change(select(), { target: { value: '1' } });
    expect(set).toHaveBeenCalledWith('numberOfDetail', '1');
    expect(set).toHaveBeenCalledWith('detailReason', '');
  });

  it('lets the CCR edit an existing reason', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, numberOfDetail: '2', detailReason: 'customer added a second car' }} set={set} locked={false} eligibility={ready('claim40')} />);
    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect(reasonBox()).toHaveValue('customer added a second car');
    fireEvent.change(reasonBox(), { target: { value: 'customer added two more cars' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(set).toHaveBeenCalledWith('detailReason', 'customer added two more cars');
    expect(set).toHaveBeenCalledWith('numberOfDetail', '2');
  });

  it('shows the filed reason read-only on a locked form', () => {
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, numberOfDetail: '2', detailReason: 'customer added a second car' }} set={vi.fn()} locked eligibility={ready(null)} />);
    expect(screen.getByText(/customer added a second car/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /edit/i })).toBeNull();
  });
});

describe('ClaimAllowanceSection — Early Job $25', () => {
  const view = (state: 'SCHEDULED' | 'ON_TIME' | 'LATE' | 'UNTAGGED', capReached = false) =>
    ({ state, departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached });

  it('shows the $25 ticked and locked from assignment, before Start', () => {
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, numberOfDetail: '1' }} set={vi.fn()} locked
      eligibility={{ status: 'loading', allowedTier: null, reason: null, ordinal: null, earlyJob: view('SCHEDULED') }} />);
    expect(radio('$25').checked).toBe(true);
    expect(radio('$25').disabled).toBe(true);
    expect(screen.getByText('Early job (set by office)')).toBeTruthy();
    expect(screen.getByText('Depart before 08:30 to keep the $25.')).toBeTruthy();
    expect((screen.getByLabelText(/Total trip allowance/i) as HTMLInputElement).value).toBe('25');
  });

  it('keeps the $25 locked on a started form too', () => {
    const set = vi.fn();
    render(<ClaimAllowanceSection form={{ ...EMPTY_FORM, numberOfDetail: '1' }} set={set} locked={false}
      eligibility={{ ...ready('claim25'), earlyJob: view('ON_TIME') }} />);
    expect(radio('$25').checked).toBe(true);
    expect(radio('$25').disabled).toBe(true);
    expect(radio('$12').disabled).toBe(true);
    expect(screen.getByText('Early Job $25 kept.')).toBeTruthy();
    expect(screen.queryByText('Eligible')).toBeNull();
  });

  it('leaves a higher allowed $40 pickable (higher amount wins)', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ ...ready('claim40'), earlyJob: view('ON_TIME') }} />);
    expect(radio('$40').disabled).toBe(false);
    expect(radio('$25').checked).toBe(false);
    expect(screen.queryByText('Early job (set by office)')).toBeNull();
  });

  it('shows a held $25 struck through', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ ...ready(null), earlyJob: view('LATE') }} />);
    expect(radio('$25').checked).toBe(false);
    expect(screen.getByText('$25 Early Job').className).toContain('line-through');
    expect(screen.getByText('Held — Traffic reviewing')).toBeTruthy();
  });

  it('says why a cap hold happened', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ ...ready(null), earlyJob: view('LATE', true) }} />);
    expect(screen.getByText('Held — you already have an early $25 today')).toBeTruthy();
  });

  it('hides the Early Job row when untagged', () => {
    render(<ClaimAllowanceSection form={EMPTY_FORM} set={vi.fn()} locked={false}
      eligibility={{ ...ready(null, 'No major job claim applies to this visit.'), earlyJob: view('UNTAGGED') }} />);
    expect(screen.queryByText(/Early Job/)).toBeNull();
    expect(screen.getByText('No major job claim applies to this visit.')).toBeTruthy();
  });
});
