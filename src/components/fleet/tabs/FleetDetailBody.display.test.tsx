// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ loaded: true, canView: true, canCreate: true, canEdit: () => true, canDo: () => true }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: vi.fn() }));

import FleetDetailBody from './FleetDetailBody';
import { dateWithKm, daysToDueMetric, servicingBadge, servicingIntervalText, toDisplayDate, vehicleAgeText } from './fleetListing.helpers';
import type { FleetVehicle } from './fleetListingTypes';

const BASE: FleetVehicle = {
  id: 'V1',
  vehicleNumber: 'SGB 1234A',
  model: 'Toyota Hiace',
  customerName: '#N/A',
  servicingOverdue: '4.Overdue',
  servicingDaysToDue: '-3',
  ltaDaysToDue: '#N/A',
  avpDaysToDue: '10',
  servicingIntervalMonths: '6',
  servicingIntervalKm: '#N/A',
  regDate: '13 Mar 2024',
  contractEndDate: '2029-09-12',
  ltaDueDate: '2 Sept 2026',
  towingVendor: '#N/A',
  accidentTo: 'N/A',
  ageOfVehicle: '#N/A',
  obuNumber: '#N/A',
  workshop: 'Ah Hock Motor Workshop & Panel Beating Services (Kaki Bukit Industrial Terrace) Pte Ltd',
};

function renderBody(v: Partial<FleetVehicle> = {}) {
  const full = { ...BASE, ...v } as FleetVehicle;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FleetDetailBody v={full} svcBadge={servicingBadge(String(full.servicingOverdue))} handleSave={vi.fn()} canEdit={() => true} />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: {} }) }))));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Fleet detail — identity header', () => {
  it('shows plate, StatusBadge, concise context and drops a #N/A customer', () => {
    renderBody();
    expect(screen.getByRole('heading', { level: 3, name: 'SGB 1234A' })).toBeTruthy();
    expect(screen.getByText('OVERDUE').className).toContain('--status-danger-bg');
    expect(screen.getByTestId('record-header-context').textContent).toBe('Toyota Hiace');
  });

  it('labels counters in text, marks overdue in words, omits a #N/A counter', () => {
    renderBody();
    expect(screen.getByText('SVC 3d overdue')).toBeTruthy();
    expect(screen.getByText('AVP 10d')).toBeTruthy();
    expect(within(document.querySelector('header')!).queryByText(/^LTA /)).toBeNull();
  });

  it('links to the vehicle history for the plate', () => {
    renderBody();
    expect(screen.getByRole('link', { name: 'Vehicle history' }).getAttribute('href')).toBe('/vehicle-history?vehicle=SGB%201234A');
  });
});

describe('Fleet detail — display formatting', () => {
  it('formats read-only and editable dates as "dd Mon yyyy" with "Sep"', () => {
    renderBody();
    expect(screen.getByText('13 Mar 2024')).toBeTruthy();
    expect(screen.getByText('12 Sep 2029')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit ltaDueDate' }).textContent).toBe('02 Sep 2026');
  });

  it('treats #N/A as missing in fleet cells but shows N/A verbatim', () => {
    renderBody();
    const vendor = screen.getByRole('button', { name: 'Edit towingVendor' });
    expect(within(vendor).getByText('Not recorded')).toBeTruthy();
    expect(within(vendor).getByTitle('Source value: #N/A')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit accidentTo' }).textContent).toBe('N/A');
    expect(screen.queryByText('OBU Number')).toBeNull();
    expect(screen.queryByText('Age')).toBeNull();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('never leaks #N/A into composed cells', () => {
    renderBody();
    expect(screen.getByText('6 mo')).toBeTruthy();
    expect(document.body.textContent).not.toContain('#N/A');
  });

  it('empty editors show an em dash, not a hyphen', () => {
    renderBody({ towPhone: '' });
    const phone = screen.getByRole('button', { name: 'Edit towPhone' });
    expect(phone.textContent).toBe('—Not recorded');
  });

  it('long names wrap instead of overflowing', () => {
    renderBody();
    expect(screen.getByRole('button', { name: 'Edit workshop' }).className).toContain('[overflow-wrap:anywhere]');
  });

  it('uses label/value pairs and no fixed multi-column grids', () => {
    renderBody();
    const dls = document.querySelectorAll('dl');
    expect(dls.length).toBeGreaterThan(5);
    for (const dl of dls) expect(dl.className).toContain('grid-cols-1');
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('mounts no section nav (inline expansion, spec D4)', () => {
    renderBody();
    expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull();
  });
});

describe('fleet display helpers', () => {
  it('daysToDueMetric', () => {
    expect(daysToDueMetric('SVC', '-3')).toEqual({ label: 'SVC', value: '3d', overdue: true });
    expect(daysToDueMetric('SVC', '0')).toEqual({ label: 'SVC', value: '0d' });
    expect(daysToDueMetric('SVC', ' #n/a ')).toBeNull();
    expect(daysToDueMetric('SVC', '')).toBeNull();
    expect(daysToDueMetric('SVC', 'TBC')).toEqual({ label: 'SVC', value: 'TBC' });
  });

  it('dateWithKm', () => {
    expect(dateWithKm('2027-03-20', '126000')).toBe('20 Mar 2027 (126000 km)');
    expect(dateWithKm('2027-03-20', '#N/A')).toBe('20 Mar 2027');
    expect(dateWithKm('#N/A', '126000')).toBe('126000 km');
    expect(dateWithKm('', null)).toBe('');
  });

  it('servicingIntervalText and vehicleAgeText', () => {
    expect(servicingIntervalText('6', '10000')).toBe('6 mo / 10000 km');
    expect(servicingIntervalText('#N/A', '')).toBe('');
    expect(vehicleAgeText('2.66')).toBe('2.7 yrs');
    expect(vehicleAgeText('#N/A')).toBe('');
    expect(vehicleAgeText('new')).toBe('new');
  });

  it('toDisplayDate (the stored write format) is unchanged', () => {
    expect(toDisplayDate('2026-03-25')).toBe('25 Mar 2026');
    expect(toDisplayDate('')).toBe('');
  });
});
