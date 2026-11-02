// @vitest-environment jsdom
/**
 * Characterization of the expanded Fleet vehicle detail (desktop body + the
 * mobile card copy). Written against the pre-refactor markup and kept green
 * through the record-detail presentation change: every assertion here is a
 * behaviour (labels present, onSave payloads, permission greying), not markup.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const m = vi.hoisted(() => ({ canDo: vi.fn(() => true) }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ loaded: true, canView: true, canCreate: true, canEdit: () => true, canDo: m.canDo }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: vi.fn() }));
vi.mock('@/components/fleet/DispatchCell', () => ({ default: () => null }));

import FleetDetailBody from './FleetDetailBody';
import { FleetMobileCards } from './FleetListingRows';
import { servicingBadge } from './fleetListing.helpers';
import type { FleetVehicle } from './fleetListingTypes';

const VEHICLE: FleetVehicle = {
  id: 'V1',
  vehicleNumber: 'SGB1234A',
  model: 'Toyota Hiace',
  customerName: 'Acme Logistics Pte Ltd',
  workshop: 'Ah Hock Motor',
  accidentTo: '',
  towingVendor: 'Tow Co',
  towPhone: '61234567',
  servicingIntervalMonths: '6',
  servicingIntervalKm: '10000',
  lastServicingDate: '2026-09-20',
  lastServicingMileage: '116000',
  nextServicingDate: '2027-03-20',
  nextServicingMileage: '126000',
  servicingAppBooked: 'Yes',
  servicingCannotMiss: '',
  dpsFmp: 'FMP',
  servicingDueMonth: 'Mar',
  servicingDueYear: '2027',
  workWeek: 'WK12',
  servicingOverdue: '1.Not Due',
  servicingDaysToDue: '45',
  ltaDaysToDue: '120',
  avpDaysToDue: '200',
  ltaOpenDate: '13 Mar 2026',
  ltaDueDate: '2 Sept 2026',
  ltaArranged: 'No',
  avpDueDate: '',
  vepInstall: 'Done',
  accidentRepair: 'None',
  vehicleRecall: '',
  withCarTrack: 'Yes',
  obuInstallBy: 'Vendor A',
  obuNumber: 'OBU-1',
  regDate: '13 Mar 2024',
  typeOfVehicle: 'Van',
  fuelType: 'Diesel',
  ageOfVehicle: '2.66',
  contractStartDate: '2024-03-13',
  contractEndDate: '2029-03-12',
  coeEnd: '2034-03-12',
  noReplClause: 'No',
  transportCharges: '50',
  picContract: 'Jane',
  keysTotal: 2,
  keysHanded: 1,
  keysMissing: false,
  datePassKey: '2026-03-01',
  dateReturnKey: '',
  keyRemarks: '',
  warrantyRemarks: 'Warranty till 2027',
  remarks1: 'Internal note',
  remarks2: '',
  userRemarks: '',
};

/** Every label in the spec §1.1 inventory (desktop) — guards "no new fields". */
const DESKTOP_LABELS = [
  'Workshop', 'Accident To', 'Towing Vendor', 'Tow Phone',
  'Interval', 'Last SVC', 'Next SVC', 'App Booked', 'Cannot Miss', 'FMP', 'Due Month', 'Work Week',
  'LTA Open', 'LTA Due', 'LTA Arranged', 'AVP Due', 'VEP Install', 'Accident Repair', 'Car Track', 'OBU By', 'OBU Number',
  'Reg Date', 'Type', 'Fuel Type', 'Age', 'Contract Start', 'Contract End', 'COE End', 'No Repl Clause', 'Transport Charges', 'PIC Contract',
  'Total Keys', 'Handed To Customer', 'On Hand', 'Date Pass Key', 'Date Return Key',
  'Warranty', 'Internal Remarks', 'Remarks 2', 'User Remarks',
];

/** Fleet editors with no permission gate today (spec F1 / risk R2). */
const UNGATED = ['accidentTo', 'towingVendor', 'towPhone', 'servicingCannotMiss', 'remarks2', 'ltaOpenDate', 'ltaDueDate', 'avpDueDate'];
/** Editors greyed when the role has no grant. */
const GATED = ['workshop', 'servicingAppBooked', 'dpsFmp', 'ltaArranged', 'vepInstall', 'transportCharges', 'picContract', 'warrantyRemarks', 'remarks1', 'userRemarks'];

function renderBody(opts: { v?: Partial<FleetVehicle>; canEdit?: (f: string) => boolean } = {}) {
  const handleSave = vi.fn();
  const v = { ...VEHICLE, ...opts.v } as FleetVehicle;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FleetDetailBody v={v} svcBadge={servicingBadge(String(v.servicingOverdue ?? ''))} handleSave={handleSave} canEdit={opts.canEdit ?? (() => true)} />
    </QueryClientProvider>,
  );
  return handleSave;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.canDo.mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: {} }) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('FleetDetailBody — identity and inventory', () => {
  it('shows the plate, model, customer and servicing status', () => {
    renderBody();
    expect(screen.getAllByText('SGB1234A').length).toBeGreaterThan(0);
    expect(screen.getByText(/Toyota Hiace/)).toBeTruthy();
    expect(screen.getByText(/Acme Logistics Pte Ltd/)).toBeTruthy();
    expect(screen.getByText('OK')).toBeTruthy();
    expect(screen.getByText(/SVC 45d/)).toBeTruthy();
  });

  it('renders every inventory label and the six sections', () => {
    renderBody();
    for (const label of DESKTOP_LABELS) expect(screen.getAllByText(label, { exact: true }).length, label).toBeGreaterThan(0);
    for (const title of ['Operations', 'Servicing', 'Inspections & Compliance', 'Registration & Contract', 'Keys', 'Remarks']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    }
  });

  it('hides empty read-only cells as before (Vehicle Recall is empty)', () => {
    renderBody();
    expect(screen.queryByText('Vehicle Recall')).toBeNull();
  });
});

describe('FleetDetailBody — inline edit and save', () => {
  it('EditCell: click, type, blur saves (id, field, trimmed value)', () => {
    const save = renderBody();
    fireEvent.click(screen.getByRole('button', { name: 'Edit workshop' }));
    const input = screen.getByRole('textbox', { name: 'Edit workshop' });
    fireEvent.change(input, { target: { value: '  New Workshop  ' } });
    fireEvent.blur(input);
    expect(save).toHaveBeenCalledWith('V1', 'workshop', 'New Workshop');
  });

  it('EditCell: Enter commits; unchanged value does not save', () => {
    const save = renderBody();
    fireEvent.click(screen.getByRole('button', { name: 'Edit towPhone' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Edit towPhone' }), { key: 'Enter' });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit towPhone' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit towPhone' }), { target: { value: '69999999' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Edit towPhone' }), { key: 'Enter' });
    expect(save).toHaveBeenCalledWith('V1', 'towPhone', '69999999');
  });

  it('EditCell: Escape cancels and reopening starts from the stored value', () => {
    const save = renderBody();
    fireEvent.click(screen.getByRole('button', { name: 'Edit towingVendor' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Edit towingVendor' }), { target: { value: 'Draft' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Edit towingVendor' }), { key: 'Escape' });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit towingVendor' }));
    expect((screen.getByRole('textbox', { name: 'Edit towingVendor' }) as HTMLInputElement).value).toBe('Tow Co');
  });

  it('opening an editor on an empty value seeds an empty draft', () => {
    renderBody();
    fireEvent.click(screen.getByRole('button', { name: 'Edit accidentTo' }));
    expect((screen.getByRole('textbox', { name: 'Edit accidentTo' }) as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Edit remarks2' }));
    expect((screen.getByRole('textbox', { name: 'Edit remarks2' }) as HTMLTextAreaElement).value).toBe('');
  });

  it('a fleet #N/A shows as missing but the editor seeds the raw #N/A; unchanged blur saves nothing', () => {
    const save = renderBody({ v: { towingVendor: '#N/A', warrantyRemarks: '#N/A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit towingVendor' }));
    const input = screen.getByRole('textbox', { name: 'Edit towingVendor' }) as HTMLInputElement;
    expect(input.value).toBe('#N/A');
    fireEvent.blur(input);
    fireEvent.click(screen.getByRole('button', { name: 'Edit warrantyRemarks' }));
    expect((screen.getByRole('textbox', { name: 'Edit warrantyRemarks' }) as HTMLTextAreaElement).value).toBe('#N/A');
    expect(save).not.toHaveBeenCalled();
  });

  it('EditArea: blur saves remarks', () => {
    const save = renderBody();
    fireEvent.click(screen.getByRole('button', { name: 'Edit remarks1' }));
    const area = screen.getByRole('textbox', { name: 'Edit remarks1' });
    fireEvent.change(area, { target: { value: 'line 1\nline 2' } });
    fireEvent.blur(area);
    expect(save).toHaveBeenCalledWith('V1', 'remarks1', 'line 1\nline 2');
  });

  it('EditDate: seeds the picker with ISO and saves the stored "dd Mon yyyy" text', () => {
    const save = renderBody();
    fireEvent.click(screen.getByRole('button', { name: 'Edit ltaDueDate' }));
    const picker = screen.getByLabelText('Edit LTA Due') as HTMLInputElement;
    expect(picker.value).toBe('2026-09-02');
    fireEvent.change(picker, { target: { value: '2026-03-25' } });
    expect(save).toHaveBeenCalledWith('V1', 'ltaDueDate', '25 Mar 2026');
  });

  it('Keys: blur saves numbers, dates as ISO, remarks; Missing saves 1/0', () => {
    const save = renderBody();
    const total = screen.getByLabelText('Total keys');
    fireEvent.change(total, { target: { value: '3' } });
    fireEvent.blur(total);
    expect(save).toHaveBeenCalledWith('V1', 'keysTotal', '3');
    const pass = screen.getByLabelText('Date pass key');
    fireEvent.change(pass, { target: { value: '2026-04-01' } });
    fireEvent.blur(pass);
    expect(save).toHaveBeenCalledWith('V1', 'datePassKey', '2026-04-01');
    const remarks = screen.getByLabelText('Key remarks');
    fireEvent.change(remarks, { target: { value: 'Spare in safe' } });
    fireEvent.blur(remarks);
    expect(save).toHaveBeenCalledWith('V1', 'keyRemarks', 'Spare in safe');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(save).toHaveBeenCalledWith('V1', 'keysMissing', '1');
    expect(screen.getByText('1', { selector: '.font-mono' })).toBeTruthy();
  });

  it('Last SVC correction stays gated by correct-servicing', () => {
    renderBody();
    expect(screen.getByRole('button', { name: 'Edit last servicing' })).toBeTruthy();
    cleanup();
    m.canDo.mockReturnValue(false);
    renderBody();
    expect(screen.queryByRole('button', { name: 'Edit last servicing' })).toBeNull();
  });
});

describe('FleetDetailBody — permission denied', () => {
  it('greys gated editors and Keys inputs, leaves the ungated ones enabled (R2, unchanged)', () => {
    renderBody({ canEdit: () => false });
    for (const field of GATED) {
      expect(screen.getByLabelText(`${field} (read-only)`), field).toBeTruthy();
      expect(screen.queryByRole('button', { name: `Edit ${field}` }), field).toBeNull();
    }
    for (const field of UNGATED) expect(screen.getByRole('button', { name: `Edit ${field}` }), field).toBeTruthy();
    for (const label of ['Total keys', 'Keys handed to customer', 'Date pass key', 'Date return key', 'Key remarks']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled, label).toBe(true);
    }
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
  });

  it('null grants (still loading) grey nothing', () => {
    renderBody({ canEdit: () => true });
    expect(screen.queryAllByLabelText(/\(read-only\)$/)).toHaveLength(0);
  });
});

describe('FleetMobileCards — expanded subset', () => {
  function renderMobile(canEdit: (f: string) => boolean = () => true) {
    const handleSave = vi.fn();
    const onExpand = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FleetMobileCards vehicles={[VEHICLE]} expandedId="V1" onExpand={onExpand} handleSave={handleSave} canEdit={canEdit} dispatchMode="fleet" />
      </QueryClientProvider>,
    );
    return { handleSave, onExpand };
  }

  it('shows Operations, Servicing and Remarks only and saves edits without collapsing the card', () => {
    const { handleSave, onExpand } = renderMobile();
    for (const title of ['Operations', 'Servicing', 'Remarks']) expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Keys' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit workshop' }));
    const input = screen.getByRole('textbox', { name: 'Edit workshop' });
    fireEvent.change(input, { target: { value: 'Mobile WS' } });
    fireEvent.blur(input);
    expect(handleSave).toHaveBeenCalledWith('V1', 'workshop', 'Mobile WS');
    expect(onExpand).not.toHaveBeenCalled();
  });

  it('greys gated editors on mobile too', () => {
    renderMobile(() => false);
    expect(screen.getByLabelText('workshop (read-only)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit accidentTo' })).toBeTruthy();
  });
});
