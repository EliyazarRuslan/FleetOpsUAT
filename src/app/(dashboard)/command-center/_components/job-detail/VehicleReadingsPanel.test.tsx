// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleReadingsPanel from './VehicleReadingsPanel';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const row = (over: Record<string, unknown>) => ({
  role: 'USER', checkpoint: 'START', visitSeq: 1, vehicleNo: 'GBN2441A', odometer: 81204, energy: 'FUEL',
  fuelEighths: 4, batteryPct: null, photoTakenAt: '2026-09-30T00:55:00Z', photoUrl: '/uploads/a.jpg',
  capturedBy: 'Ravi Kumar', capturedAt: '2026-09-30T01:00:00Z', ...over,
});

function renderWith(data: unknown[]) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ success: true, data }) })));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><VehicleReadingsPanel jobId="job-1" /></QueryClientProvider>);
}

describe('VehicleReadingsPanel', () => {
  it('distinguishes markings from uploads still in transit', async () => {
    renderWith([row({ photoUrl: null, photoTakenAt: null })]);
    expect(await screen.findByText('No photo — from vehicle marking')).toBeTruthy();
    expect(screen.queryByText('Photo pending')).toBeNull();
  });

  it('lists each check with km, fuel/battery and photo, and the replacement usage', async () => {
    renderWith([
      row({}),
      row({ role: 'REPLACEMENT', checkpoint: 'HANDOVER', visitSeq: null, vehicleNo: 'GBJ5048D', odometer: 5012, energy: 'EV', fuelEighths: null, batteryPct: 90, photoUrl: null }),
      row({ role: 'REPLACEMENT', checkpoint: 'RETURN', visitSeq: null, vehicleNo: 'GBJ5048D', odometer: 5190, energy: 'EV', fuelEighths: null, batteryPct: 60, photoTakenAt: '2026-09-28T01:00:00Z' }),
    ]);
    expect(await screen.findByText(/81,204 km/)).toBeTruthy();
    expect(screen.getByText(/Fuel\s*1\/2/)).toBeTruthy();
    expect(screen.getByText('Photo pending')).toBeTruthy();
    expect(screen.getByText('Old photo')).toBeTruthy();
    expect(screen.getByText('Replacement on loan: 178 km driven · 30% battery used')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Dashboard photo/ })).toHaveLength(2);
  });

  it('labels a replacement read at Start with its visit number', async () => {
    renderWith([row({ role: 'REPLACEMENT', checkpoint: 'START', visitSeq: 2, vehicleNo: 'GBJ5048D', odometer: 5012 })]);
    expect(await screen.findByText(/Start · visit 02/)).toBeTruthy();
    expect(screen.getByText(/^Replacement/)).toBeTruthy();
  });

  it('labels a customer vehicle read at Collected', async () => {
    renderWith([row({ checkpoint: 'COLLECTED', visitSeq: 2 })]);
    expect(await screen.findByText(/Collected · visit 02/)).toBeTruthy();
  });

  it('says when nothing is filed yet', async () => {
    renderWith([]);
    expect(await screen.findByText('No dashboard checks filed yet.')).toBeTruthy();
  });

  it('draws the checks table without a rounded box (photo thumbnails keep theirs)', async () => {
    renderWith([row({})]);
    await screen.findByText(/81,204 km/);
    expect(document.querySelector('.rounded-lg')).toBeNull();
    expect(screen.getByRole('link', { name: /Dashboard photo/ }).className).toContain('rounded-md');
  });
});
