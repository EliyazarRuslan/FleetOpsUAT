/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';

const cfg = vi.hoisted(() => ({
  value: { tyreMaxAgeYears: 5, treadReplaceMm: 3, legalTreadMm: 1.6, schemaReady: true },
}));
vi.mock('./usePreopenConfig', () => ({ usePreopenConfig: () => cfg.value }));

import TyreGrid from './TyreGrid';

afterEach(cleanup);
beforeEach(() => {
  cfg.value = { tyreMaxAgeYears: 5, treadReplaceMm: 3, legalTreadMm: 1.6, schemaReady: true };
});

const NOW = new Date('2026-11-05T00:00:00Z');
const WHEELS = ['Front left', 'Front right', 'Rear left', 'Rear right', 'Spare'];

function renderGrid(data: VoucherFormData = {}, extra: { readOnly?: boolean; disabled?: boolean } = {}) {
  const onChange = vi.fn();
  render(<TyreGrid data={data} onChange={onChange} now={NOW} {...extra} />);
  return onChange;
}

const wheel = (name: string) => within(screen.getByRole('group', { name }));

describe('TyreGrid — layout and inputs', () => {
  it('shows five rows, each with DOT, tread and a sidewall OK/Damaged pair', () => {
    renderGrid();
    expect(screen.getAllByRole('group')).toHaveLength(5);
    for (const name of WHEELS) {
      const row = wheel(name);
      expect(row.getByLabelText(`${name} DOT (WWYY)`)).toBeInTheDocument();
      expect(row.getByLabelText(`${name} tread mm`)).toBeInTheDocument();
      expect(row.getByRole('button', { name: 'OK' })).toBeInTheDocument();
      expect(row.getByRole('button', { name: 'Damaged' })).toBeInTheDocument();
    }
  });

  it('DOT input is numeric, 4 characters, WWYY pattern, and writes the flat template key', () => {
    const onChange = renderGrid();
    const dot = screen.getByLabelText('Front left DOT (WWYY)');
    expect(dot).toHaveAttribute('inputmode', 'numeric');
    expect(dot).toHaveAttribute('maxlength', '4');
    expect(dot).toHaveAttribute('pattern', '[0-9]{4}');
    fireEvent.change(dot, { target: { value: '2423' } });
    expect(onChange).toHaveBeenCalledWith('tyres.dotFL', '2423');
  });

  it('DOT input drops non-digits', () => {
    const onChange = renderGrid();
    fireEvent.change(screen.getByLabelText('Rear right DOT (WWYY)'), { target: { value: '24a3' } });
    expect(onChange).toHaveBeenCalledWith('tyres.dotRR', '243');
  });

  it('tread input is decimal and writes the flat key', () => {
    const onChange = renderGrid();
    const tread = screen.getByLabelText('Spare tread mm');
    expect(tread).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(tread, { target: { value: '4.5' } });
    expect(onChange).toHaveBeenCalledWith('tyres.treadSP', '4.5');
  });

  it('sidewall chips write OK / DAMAGED and a re-tap clears', () => {
    const onChange = renderGrid({ 'tyres.sidewallFR': 'OK' });
    const row = wheel('Front right');
    expect(row.getByRole('button', { name: 'OK' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(row.getByRole('button', { name: 'Damaged' }));
    expect(onChange).toHaveBeenCalledWith('tyres.sidewallFR', 'DAMAGED');
    fireEvent.click(row.getByRole('button', { name: 'OK' }));
    expect(onChange).toHaveBeenCalledWith('tyres.sidewallFR', null);
  });

  it('controls keep a 44px touch target', () => {
    renderGrid();
    const row = wheel('Front left');
    expect(row.getByLabelText('Front left DOT (WWYY)').className).toContain('min-h-[44px]');
    expect(row.getByLabelText('Front left tread mm').className).toContain('min-h-[44px]');
    expect(row.getByRole('button', { name: 'Damaged' }).className).toContain('min-h-[44px]');
  });

  it('disabled turns every control off', () => {
    renderGrid({}, { disabled: true });
    expect(screen.getByLabelText('Front left DOT (WWYY)')).toBeDisabled();
    expect(wheel('Spare').getByRole('button', { name: 'OK' })).toBeDisabled();
  });
});

describe('TyreGrid — advisory flags', () => {
  it('flags an old tyre, a tread below legal and a damaged sidewall', () => {
    renderGrid({
      'tyres.dotFL': '0118',
      'tyres.treadFL': '1.2',
      'tyres.sidewallFL': 'DAMAGED',
    });
    const row = wheel('Front left');
    expect(row.getByText('Over 5 years')).toHaveAttribute('data-tone', 'warning');
    expect(row.getByText('Below legal 1.6 mm')).toHaveAttribute('data-tone', 'danger');
    expect(row.getByText('Sidewall damaged')).toHaveAttribute('data-tone', 'danger');
    expect(row.queryByText(/Replace soon/)).toBeNull();
  });

  it('flags replace-soon with the configured threshold', () => {
    renderGrid({ 'tyres.treadRL': '2.4' });
    expect(wheel('Rear left').getByText('Replace soon (< 3 mm)')).toHaveAttribute('data-tone', 'warning');
  });

  it('uses the served thresholds, not the defaults', () => {
    cfg.value = { tyreMaxAgeYears: 8, treadReplaceMm: 4, legalTreadMm: 1.6, schemaReady: true };
    renderGrid({ 'tyres.dotRR': '0120', 'tyres.treadRR': '3.5' });
    const row = wheel('Rear right');
    expect(row.queryByText(/^Over \d+ years$/)).toBeNull();
    expect(row.getByText('Replace soon (< 4 mm)')).toBeInTheDocument();
  });

  it('a healthy tyre raises no flag', () => {
    renderGrid({ 'tyres.dotFR': '2025', 'tyres.treadFR': '6', 'tyres.sidewallFR': 'OK' });
    const row = wheel('Front right');
    expect(row.queryByText(/Over|Below legal|Replace soon|Sidewall damaged/)).toBeNull();
    expect(row.queryByText(/Enter week \+ year/)).toBeNull();
  });

  it('an invalid DOT shows the inline hint; a blank one does not', () => {
    renderGrid({ 'tyres.dotFL': '6024', 'tyres.dotFR': '' });
    expect(wheel('Front left').getByText('Enter week + year, e.g. 2423')).toBeInTheDocument();
    expect(wheel('Front right').queryByText('Enter week + year, e.g. 2423')).toBeNull();
  });

  it('a DOT week that has not started yet is invalid', () => {
    renderGrid({ 'tyres.dotSP': '0130' });
    expect(wheel('Spare').getByText('Enter week + year, e.g. 2423')).toBeInTheDocument();
  });
});

describe('TyreGrid — read-only', () => {
  it('renders the answers as text, with no controls', () => {
    renderGrid(
      { 'tyres.dotFL': '2423', 'tyres.treadFL': '5.5', 'tyres.sidewallFL': 'DAMAGED' },
      { readOnly: true },
    );
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    const row = wheel('Front left');
    expect(row.getByText('2423')).toBeInTheDocument();
    expect(row.getByText('5.5 mm')).toBeInTheDocument();
    expect(row.getByText('Damaged')).toBeInTheDocument();
    expect(row.getByText('Sidewall damaged')).toBeInTheDocument();
    expect(wheel('Spare').getAllByText('—').length).toBeGreaterThan(0);
  });
});
