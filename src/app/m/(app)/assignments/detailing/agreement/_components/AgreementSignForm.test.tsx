/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LATIN1_MESSAGE } from '../../_lib/agreementTypes';
import AgreementSignForm from './AgreementSignForm';

vi.mock('@/components/mobile/SignaturePad', () => ({
  default: ({ onChange, disabled }: { onChange: (b: Blob | null) => void; disabled?: boolean }) => (
    <>
      <button type="button" disabled={disabled} onClick={() => onChange(new Blob(['png'], { type: 'image/png' }))}>Draw</button>
      <button type="button" disabled={disabled} onClick={() => onChange(null)}>Clear pad</button>
    </>
  ),
}));

afterEach(cleanup);

const NOW = () => new Date('2026-12-18T02:30:00Z');
const signBtn = () => screen.getByRole('button', { name: 'Sign agreement' });

function setup(over: Partial<Parameters<typeof AgreementSignForm>[0]> = {}) {
  const onSign = vi.fn();
  const onUnable = vi.fn();
  render(<AgreementSignForm prefillName="Lim Ah Seng" witnessName="Tan CCR" onSign={onSign} onUnable={onUnable} now={NOW} {...over} />);
  return { onSign, onUnable };
}

function fillValid() {
  fireEvent.change(screen.getByLabelText('NRIC / FIN (last 4)'), { target: { value: '123a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'I have read and agree to the terms of this agreement' }));
}

describe('AgreementSignForm', () => {
  it('prefills the name with the ID hint and shows the CCR as witness', () => {
    setup();
    expect(screen.getByLabelText('Name')).toHaveValue('Lim Ah Seng');
    expect(screen.getByText("Check the name matches the customer's ID")).toBeInTheDocument();
    expect(screen.getByText(/Witness: Tan CCR \(you\) · 18 Dec/)).toBeInTheDocument();
  });

  it('keeps Sign agreement disabled until ink, a valid NRIC and the tick are all there', () => {
    setup();
    expect(signBtn()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('NRIC / FIN (last 4)'), { target: { value: '123A' } });
    expect(signBtn()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
    expect(signBtn()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I have read and agree to the terms of this agreement' }));
    expect(signBtn()).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear pad' }));
    expect(signBtn()).toBeDisabled();
  });

  it('stays disabled while busy, with a blank name, or with a bad NRIC', () => {
    const { rerender } = render(<AgreementSignForm prefillName="Lim" witnessName="Tan" onSign={vi.fn()} now={NOW} />);
    fillValid();
    expect(signBtn()).toBeEnabled();
    rerender(<AgreementSignForm prefillName="Lim" witnessName="Tan" onSign={vi.fn()} now={NOW} busy />);
    expect(signBtn()).toBeDisabled();
    rerender(<AgreementSignForm prefillName="Lim" witnessName="Tan" onSign={vi.fn()} now={NOW} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '   ' } });
    expect(signBtn()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Lim' } });
    fireEvent.change(screen.getByLabelText('NRIC / FIN (last 4)'), { target: { value: '12A3' } });
    expect(signBtn()).toBeDisabled();
  });

  it('shows the Latin-1 line for a name the PDF cannot print', () => {
    setup();
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: '林阿成' } });
    fireEvent.blur(name);
    expect(screen.getByText(LATIN1_MESSAGE)).toBeInTheDocument();
    fillValid();
    expect(signBtn()).toBeDisabled();
  });

  it('a prefilled name the PDF cannot print says why at once (it is never blurred)', () => {
    setup({ prefillName: 'O’Brien' });
    expect(screen.getByText(LATIN1_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-describedby', expect.stringContaining('-name-err'));
  });

  it('a full-length bad NRIC says why without waiting for blur', () => {
    setup();
    fireEvent.change(screen.getByLabelText('NRIC / FIN (last 4)'), { target: { value: '1234' } });
    expect(screen.getByText('Use 3 digits and the letter, e.g. 123A.')).toBeInTheDocument();
  });

  it('shows the witness time on a 24-hour clock from 00, never 24', () => {
    render(<AgreementSignForm prefillName="Lim" witnessName="Tan" onSign={vi.fn()} now={() => new Date('2026-12-17T16:05:00Z')} />);
    expect(screen.getByText(/Witness: Tan \(you\) · 18 Dec(,)? 00:05/)).toBeInTheDocument();
  });

  it('No NRIC/FIN swaps the NRIC check for the passport note', () => {
    setup();
    fillValid();
    expect(signBtn()).toBeEnabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'No NRIC/FIN' }));
    expect(screen.queryByLabelText('NRIC / FIN (last 4)')).not.toBeInTheDocument();
    const note = screen.getByLabelText('Passport no. or note');
    expect(signBtn()).toBeDisabled();
    fireEvent.blur(note);
    expect(screen.getByText('Enter the passport number or a note.')).toBeInTheDocument();
    fireEvent.change(note, { target: { value: 'Passport E1234567' } });
    expect(signBtn()).toBeEnabled();
  });

  it('sends the NRIC branch, upper-cased and trimmed', () => {
    const { onSign } = setup();
    fireEvent.change(screen.getByLabelText('Designation (optional)'), { target: { value: ' Director ' } });
    fillValid();
    fireEvent.click(signBtn());
    expect(onSign).toHaveBeenCalledTimes(1);
    const { png, fields } = onSign.mock.calls[0][0];
    expect(png).toBeInstanceOf(Blob);
    expect(fields).toEqual({ name: 'Lim Ah Seng', designation: 'Director', nricLast4: '123A', signedAt: '2026-12-18T02:30:00.000Z' });
  });

  it('sends the no-NRIC branch with the note', () => {
    const { onSign } = setup();
    fillValid();
    fireEvent.click(screen.getByRole('checkbox', { name: 'No NRIC/FIN' }));
    fireEvent.change(screen.getByLabelText('Passport no. or note'), { target: { value: ' E1234567 ' } });
    fireEvent.click(signBtn());
    const { fields } = onSign.mock.calls[0][0];
    expect(fields).toMatchObject({ noNric: true, idNote: 'E1234567' });
    expect(fields).not.toHaveProperty('nricLast4');
  });

  it("offers Can't get signature only when the page passes onUnable", () => {
    const { onUnable } = setup();
    fireEvent.click(screen.getByRole('button', { name: "Can't get signature" }));
    expect(onUnable).toHaveBeenCalled();
    cleanup();
    render(<AgreementSignForm prefillName={null} witnessName="Tan" onSign={vi.fn()} now={NOW} />);
    expect(screen.queryByRole('button', { name: "Can't get signature" })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('');
  });

  it('shows the error as an alert', () => {
    setup({ error: 'This agreement was replaced — reload it.' });
    expect(screen.getByRole('alert')).toHaveTextContent('This agreement was replaced — reload it.');
  });
});

it('keeps witness time stable while editing and signs at the actual press time', () => {
  const later = new Date('2026-12-18T02:35:00Z');
  const now = vi.fn(NOW).mockReturnValueOnce(NOW()).mockReturnValue(later);
  const { onSign } = setup({ now });
  fillValid();
  expect(screen.getByText(/Witness: Tan CCR .*10:30/)).toBeInTheDocument();
  fireEvent.click(signBtn());
  expect(onSign.mock.calls[0][0].fields.signedAt).toBe(later.toISOString());
});
