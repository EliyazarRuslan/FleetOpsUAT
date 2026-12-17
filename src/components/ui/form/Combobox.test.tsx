// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Combobox from './Combobox';
import LookupDraftScope from './LookupDraftScope';
import SubmitHint from './SubmitHint';

afterEach(cleanup);

const OPTIONS = [
  { value: 'DPS', label: 'DPS Pandan' },
  { value: 'KAH', label: 'Kah Motor' },
  { value: 'BC', label: 'Borneo Collision' },
];

function setup(extra: Partial<React.ComponentProps<typeof Combobox>> = {}) {
  const onChange = vi.fn();
  render(<Combobox id="ws" label="Workshop" noun="workshops" value="" onChange={onChange} options={OPTIONS} {...extra} />);
  return { onChange, input: screen.getByRole('combobox', { name: 'Workshop' }) };
}

describe('Combobox', () => {
  it('filters as you type and picks with arrows + Enter', () => {
    const { onChange, input } = setup();
    fireEvent.change(input, { target: { value: 'o' } });
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(input, { target: { value: 'kah' } });
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Kah Motor']);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('KAH', OPTIONS[1]);
  });

  it('moves the active option with ArrowDown and exposes it via aria-activedescendant', () => {
    const { input } = setup();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input.getAttribute('aria-activedescendant')).toBe('ws-opt-1');
    fireEvent.keyDown(input, { key: 'End' });
    expect(input.getAttribute('aria-activedescendant')).toBe('ws-opt-2');
  });

  it("says \"No workshops match 'zz'\" and refuses free text by default", () => {
    const { onChange, input } = setup();
    fireEvent.change(input, { target: { value: 'zz' } });
    expect(screen.getByText("No workshops match 'zz'")).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers an explicit free-text row only when allowed', () => {
    const { onChange, input } = setup({ allowFreeText: true, uppercase: true });
    fireEvent.change(input, { target: { value: 'sxx1' } });
    fireEvent.click(screen.getByRole('option', { name: "Use 'SXX1'" }));
    expect(onChange).toHaveBeenCalledWith('SXX1', undefined);
  });

  it('Escape closes the list and keeps the stored label', () => {
    const { input } = setup({ value: 'DPS' });
    expect((input as HTMLInputElement).value).toBe('DPS Pandan');
    fireEvent.change(input, { target: { value: 'k' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect((input as HTMLInputElement).value).toBe('DPS Pandan');
  });

  it('reports typed text for async lookups', () => {
    const onQueryChange = vi.fn();
    const { input } = setup({ onQueryChange });
    fireEvent.change(input, { target: { value: 'bor' } });
    expect(onQueryChange).toHaveBeenLastCalledWith('bor');
  });

  it('keeps unmatched typed text on blur and says to pick from the list', () => {
    const { onChange, input } = setup();
    fireEvent.change(input, { target: { value: 'zz' } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('zz');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Pick a workshop from the list')).toBeTruthy();
  });

  it('reopens with the unmatched text and clears the message once an option is picked', () => {
    const { onChange, input } = setup();
    fireEvent.change(input, { target: { value: 'kah m' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    fireEvent.blur(input);
    expect(screen.getByText('Pick a workshop from the list')).toBeTruthy();
    fireEvent.click(input);
    expect((input as HTMLInputElement).value).toBe('kah m');
    fireEvent.click(screen.getByRole('option', { name: 'Kah Motor' }));
    expect(onChange).toHaveBeenCalledWith('KAH', OPTIONS[1]);
    expect(screen.queryByText('Pick a workshop from the list')).toBeNull();
  });

  it('picks the option when the typed text matches it exactly and focus leaves', () => {
    const { onChange, input } = setup();
    fireEvent.change(input, { target: { value: 'borneo collision' } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith('BC', OPTIONS[2]);
  });

  it('shows the stored value of an edit form and keeps it when typed text matches nothing', () => {
    const { onChange, input } = setup({ value: 'Legacy Garage' });
    expect((input as HTMLInputElement).value).toBe('Legacy Garage');
    fireEvent.change(input, { target: { value: 'nowhere' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('Legacy Garage');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('uses pickNoun for the message', () => {
    const { input } = setup({ pickNoun: 'company' });
    fireEvent.change(input, { target: { value: 'zz' } });
    fireEvent.blur(input);
    expect(screen.getByText('Pick a company from the list')).toBeTruthy();
  });

  it('feeds the dialog submit hint inside a LookupDraftScope', () => {
    render(
      <LookupDraftScope>
        <Combobox id="ws" label="Workshop" noun="workshops" value="" onChange={() => undefined} options={OPTIONS} />
        <SubmitHint missing={['Workshop', 'Driver']} />
      </LookupDraftScope>,
    );
    expect(screen.getByText('Missing: Workshop, Driver')).toBeTruthy();
    const input = screen.getByRole('combobox', { name: 'Workshop' });
    fireEvent.change(input, { target: { value: 'zz' } });
    fireEvent.blur(input);
    expect(screen.getByText('Pick a workshop from the list · Missing: Driver')).toBeTruthy();
  });
});

it.each(['Workshop', undefined])('locks the disabled lookup with label %s and keeps its error border', (label) => {
  const { input } = setup({ label, 'aria-label': 'Workshop', disabled: true, error: 'Required' });
  expect(input.classList).toContain('kit-text-field');
  expect(input.classList).toContain('border-[var(--color-danger)]');
  expect(input.parentElement?.dataset.locked).toBe('true');
  expect(input.parentElement?.querySelector('[data-locked-adornment]')).toBeTruthy();
});
