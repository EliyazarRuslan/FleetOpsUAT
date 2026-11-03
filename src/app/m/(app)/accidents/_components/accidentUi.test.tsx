/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PERSISTED_QUERY_KEY_PREFIXES } from '@/lib/offline/queryPersistence';
import { NricField, YesNoField } from './Fields';
import { MissingList } from './ReviewParts';
import StepReview from './StepReview';
import type { SignFlow } from './useSignFlow';

vi.mock('@/components/mobile/SignaturePad', () => ({ default: () => <div data-testid="pad" /> }));

afterEach(cleanup);

const flow = (over: Partial<SignFlow> = {}): SignFlow => ({ busy: false, error: '', outcome: null, sign: vi.fn(), ...over });

describe('NricField', () => {
  it('shows only the mask of a stored NRIC and says typing replaces it', () => {
    render(<NricField label="NRIC / FIN of driver" value="" mask="S****567D" onChange={() => {}} required />);
    expect(screen.getByText('On file: S****567D. Type to replace it.')).toBeInTheDocument();
    expect(screen.getByLabelText(/NRIC \/ FIN of driver/)).toHaveValue('');
  });

  it('upper-cases and strips spaces as typed', () => {
    const onChange = vi.fn();
    render(<NricField label="NRIC" value="" mask={undefined} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('NRIC'), { target: { value: 's123 4567d' } });
    expect(onChange).toHaveBeenCalledWith('S1234567D');
  });
});

describe('YesNoField', () => {
  it('is a radio group with a checked state (not colour only)', () => {
    render(<YesNoField label="Any injury?" value={false} onChange={() => {}} />);
    expect(screen.getByRole('radiogroup', { name: /Any injury/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'No' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('MissingList', () => {
  it('lists each unfinished step with a way back to it', () => {
    const onGo = vi.fn();
    render(<MissingList issues={[{ step: 'driver', path: 'driver.nric', message: 'x' }, { step: 'driver', path: 'driver.dob', message: 'y' }]} onGo={onGo} />);
    fireEvent.click(screen.getByRole('button', { name: /Driver/ }));
    expect(onGo).toHaveBeenCalledWith('driver');
    expect(screen.getByText('2 to fix')).toBeInTheDocument();
  });
});

describe('StepReview', () => {
  const base = { masks: {}, set: vi.fn(), errorAt: () => undefined, disabled: false, witness: 'Ahmad', onGo: vi.fn() };

  it('signing is blocked (with a visible reason) until steps are done and both boxes ticked', () => {
    render(<StepReview {...base} form={{}} issues={[{ step: 'sketch', path: 'sketch.url', message: 'x' }]} flow={flow()} />);
    expect(screen.getByRole('button', { name: 'Sign and lock the statement' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Finish the steps listed above first.');
    expect(screen.getByText(/Witnessed by/)).toHaveTextContent('Ahmad');
  });

  it('shows the verbatim PDPA consent the driver signs against', () => {
    render(<StepReview {...base} form={{}} issues={[]} flow={flow()} />);
    expect(screen.getByText(/Consent under the Personal Data Protection Act \(PDPA\)/)).toBeInTheDocument();
    expect(screen.getByText(/I\/We declare the foregoing particulars are true in every respect\./)).toBeInTheDocument();
  });

  it('ticking stamps the CCR as witness', () => {
    const set = vi.fn();
    render(<StepReview {...base} set={set} form={{}} issues={[]} flow={flow()} />);
    fireEvent.click(screen.getByLabelText(/gives the PDPA consent/));
    expect(set).toHaveBeenCalledWith('declaration', { witnessedBy: 'Ahmad', pdpaAcknowledged: true });
  });
});

describe('offline persistence', () => {
  it('no accident statement query is ever written to the on-phone query cache', () => {
    for (const key of ['mobile-accident', 'mobile-accident-file', 'mobile-accidents-mine']) {
      expect(PERSISTED_QUERY_KEY_PREFIXES).not.toContain(key);
    }
  });
});
