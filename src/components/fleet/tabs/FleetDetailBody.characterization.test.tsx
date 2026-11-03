// @vitest-environment jsdom
/**
 * Characterization of production's fleet vehicle detail (FleetDetailDrawer
 * body), run before and after the record-detail presentation port: every
 * inline editor saves under its own key, keys inputs keep their payloads,
 * permission greying and the metrics strip are unchanged.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { editFieldLabel, readOnlyFieldLabel } from '@/lib/format/fieldLabel';
import FleetDetailBody from './FleetDetailBody';
import type { FleetVehicle } from './fleetListingTypes';

vi.mock('./LastServicingField', () => ({ default: () => <div data-testid="last-svc" /> }));

const V = {
  id: 'v1', vehicleNumber: 'SBA1234A', model: 'Corolla', customerName: 'Acme', workshop: 'WS A',
  accidentTo: '', towingVendor: '', towPhone: '', servicingAppBooked: '', servicingCannotMiss: '', dpsFmp: '',
  ltaArranged: '', vepInstall: '', transportCharges: '', picContract: '', warrantyRemarks: '', remarks1: '', remarks2: '',
  userRemarks: '', regDate: '12 Jan 2020', typeOfVehicle: 'PV', fuelType: '', contractStartDate: '#N/A',
  servicingDaysToDue: -3, ltaDaysToDue: 40, avpDaysToDue: null, keysTotal: 2, keysHanded: 1, keysMissing: 0,
  keyRemarks: '', datePassKey: null, dateReturnKey: null,
} as unknown as FleetVehicle;

const EDIT = ['workshop', 'accidentTo', 'towingVendor', 'towPhone', 'servicingAppBooked', 'servicingCannotMiss', 'dpsFmp', 'ltaArranged', 'vepInstall', 'transportCharges', 'picContract'];
const GATED = ['workshop', 'servicingAppBooked', 'dpsFmp', 'ltaArranged', 'vepInstall', 'transportCharges', 'picContract'];

function setup(canEdit: (f: string) => boolean = () => true) {
  const handleSave = vi.fn();
  render(<FleetDetailBody v={V} svcBadge={null} handleSave={handleSave} canEdit={canEdit} />);
  return { handleSave };
}

afterEach(cleanup);

describe('FleetDetailBody', () => {
  it('keeps every section', () => {
    setup();
    for (const title of ['Operations', 'Servicing', 'Inspections & Compliance', 'Registration & Contract', 'Keys', 'Remarks']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    }
  });

  it('every single-line editor saves under its own key (trimmed)', () => {
    const { handleSave } = setup();
    for (const field of EDIT) {
      fireEvent.click(screen.getByRole('button', { name: editFieldLabel(field) }));
      const input = screen.getByRole('textbox', { name: editFieldLabel(field) });
      fireEvent.change(input, { target: { value: ` new-${field} ` } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(handleSave).toHaveBeenLastCalledWith('v1', field, `new-${field}`);
    }
  });

  it('remarks editors save on blur', () => {
    const { handleSave } = setup();
    for (const field of ['warrantyRemarks', 'remarks1', 'remarks2', 'userRemarks']) {
      fireEvent.click(screen.getByRole('button', { name: editFieldLabel(field) }));
      const area = screen.getByRole('textbox', { name: editFieldLabel(field) });
      fireEvent.change(area, { target: { value: `n-${field}` } });
      fireEvent.blur(area);
      expect(handleSave).toHaveBeenLastCalledWith('v1', field, `n-${field}`);
    }
  });

  it('keys: totals save on blur, Missing saves 1/0, on hand is computed', () => {
    const { handleSave } = setup();
    const total = screen.getByLabelText('Total keys');
    fireEvent.change(total, { target: { value: '3' } });
    fireEvent.blur(total);
    expect(handleSave).toHaveBeenLastCalledWith('v1', 'keysTotal', '3');
    fireEvent.click(screen.getByRole('checkbox', { name: /Missing/ }));
    expect(handleSave).toHaveBeenLastCalledWith('v1', 'keysMissing', '1');
    // On hand = total − handed (2 − 1).
    expect(screen.getByText('On Hand').parentElement?.textContent).toContain('1');
  });

  it('greys gated editors and leaves the ungated ones enabled', () => {
    setup((f) => !GATED.includes(f) && !f.startsWith('keys'));
    for (const field of GATED) expect(screen.getByLabelText(readOnlyFieldLabel(field))).toBeTruthy();
    for (const field of ['accidentTo', 'towingVendor', 'towPhone', 'servicingCannotMiss', 'remarks2']) {
      expect(screen.getByRole('button', { name: editFieldLabel(field) })).toBeTruthy();
    }
    expect((screen.getByLabelText('Total keys') as HTMLInputElement).disabled).toBe(true);
  });

  // #N/A: production printed the raw spreadsheet error; the record pieces treat
  // a confirmed #N/A as missing (the one intended change of the port).
  it('shows read-only facts, hides empty ones, never shows a spreadsheet #N/A', () => {
    setup();
    expect(screen.getByText('PV')).toBeTruthy();
    expect(screen.queryByText('Fuel Type')).toBeNull();
    expect(screen.queryByText('#N/A')).toBeNull();
    expect(screen.getByText(/SVC/)).toBeTruthy();
  });
});
