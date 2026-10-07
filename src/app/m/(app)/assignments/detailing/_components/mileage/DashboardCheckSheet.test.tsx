// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import type { PickedPhoto } from '@/lib/mobile/photoUpload';

const OLD = Date.parse('2026-09-28T01:00:00Z');
const fresh = (): PickedPhoto => ({
  file: new File([new Uint8Array(4)], 'dash.jpg', { type: 'image/jpeg', lastModified: Date.now() }),
  previewUrl: 'blob:x',
  kind: 'image',
});
const stale = (): PickedPhoto => ({ ...fresh(), file: new File([new Uint8Array(4)], 'old.jpg', { type: 'image/jpeg', lastModified: OLD }) });
let nextPhoto: () => PickedPhoto = fresh;

vi.mock('@/components/mobile/MobilePhotoPicker', () => ({
  default: ({ onChange }: { onChange: (p: PickedPhoto[]) => void }) => (
    <button type="button" onClick={() => onChange([nextPhoto()])}>Pick photo</button>
  ),
}));

import DashboardCheckSheet from './DashboardCheckSheet';

afterEach(() => {
  cleanup();
  nextPhoto = fresh;
});

function renderSheet(overrides: Partial<Parameters<typeof DashboardCheckSheet>[0]> = {}) {
  const onSubmit = vi.fn();
  render(
    <DashboardCheckSheet
      isOpen
      onClose={vi.fn()}
      eyebrow="Start visit · Customer vehicle"
      vehicleNumber="GBN2441A"
      energy="FUEL"
      floorKm={79858}
      lastServiceKm={79858}
      lastServiceDate="2026-03-05"
      nextServiceKm={89858}
      previousKm={null}
      previousLabel="Previous visit"
      confirmLabel="Start Job"
      busyLabel="Starting…"
      busy={false}
      serverError=""
      onSubmit={onSubmit}
      {...overrides}
    />,
  );
  return { onSubmit };
}

const typeKm = (v: string) => fireEvent.change(screen.getByLabelText('Current mileage'), { target: { value: v } });
const confirm = () => fireEvent.click(screen.getByRole('button', { name: 'Start Job' }));

describe('DashboardCheckSheet', () => {
  it('refuses to continue until mileage, fuel and photo are all done, and says what is missing', () => {
    const { onSubmit } = renderSheet();
    typeKm('84858');
    confirm();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Still needed: fuel level, dashboard photo')).toBeTruthy();
  });

  it('hands back a complete fuel reading and the photo', () => {
    const { onSubmit } = renderSheet();
    typeKm('84,858');
    fireEvent.click(screen.getByRole('radio', { name: '1/2 tank' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick photo' }));
    confirm();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const { reading, photo } = onSubmit.mock.calls[0][0];
    expect(reading).toMatchObject({ odometer: 84858, energy: 'FUEL', fuelEighths: 4, batteryPct: null });
    expect(reading.clientReadingId).toMatch(/^rd_[0-9a-f-]{36}$/);
    expect(reading.photoTakenAt).toMatch(/Z$/);
    expect(photo.file.name).toBe('dash.jpg');
  });

  it('points the CCR to the CCE when the servicing floor blocks the reading, not for a handover floor', () => {
    renderSheet({ floorKm: 79858, floorLabel: 'the last servicing mileage' });
    typeKm('79000');
    expect(screen.getByRole('alert').textContent).toBe('Cannot be less than the last servicing mileage (79,858 km).');
    expect(screen.getByText('Wrong last servicing? Ask your CCE to correct it on the Fleet page.')).toBeTruthy();
    typeKm('80000');
    expect(screen.queryByText(/Ask your CCE/)).toBeNull();
    cleanup();
    renderSheet({ floorKm: 5100, floorLabel: 'the handover reading' });
    typeKm('5000');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/Ask your CCE/)).toBeNull();
  });

  it('asks for battery % on an EV and blocks a reading below the floor', () => {
    const { onSubmit } = renderSheet({ energy: 'EV', floorKm: 5100, floorLabel: 'the handover reading' });
    expect(screen.getByRole('slider', { name: 'Battery level' })).toBeTruthy();
    typeKm('5000');
    expect(screen.getByRole('alert').textContent).toBe('Cannot be less than the handover reading (5,100 km).');
    fireEvent.change(screen.getByRole('slider', { name: 'Battery level' }), { target: { value: '62' } });
    fireEvent.click(screen.getByRole('button', { name: 'Pick photo' }));
    confirm();
    expect(onSubmit).not.toHaveBeenCalled();
    typeKm('5200');
    confirm();
    expect(onSubmit.mock.calls[0][0].reading).toMatchObject({ energy: 'EV', batteryPct: 62, fuelEighths: null });
  });

  it('warns about an old gallery photo but still allows it', () => {
    nextPhoto = stale;
    const { onSubmit } = renderSheet();
    typeKm('84858');
    fireEvent.click(screen.getByRole('radio', { name: 'Empty' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick photo' }));
    expect(screen.getByText(/more than 12 hours old/)).toBeTruthy();
    confirm();
    expect(onSubmit.mock.calls[0][0].reading.fuelEighths).toBe(0);
  });

  it('offers "Replacement stays with customer" only when the sheet is given a skip handler', () => {
    renderSheet();
    expect(screen.queryByRole('button', { name: 'Replacement stays with customer' })).toBeNull();
    cleanup();
    const onSkipReturn = vi.fn();
    const { onSubmit } = renderSheet({ eyebrow: 'Replacement · Return', confirmLabel: 'Confirm return', onSkipReturn });
    expect(screen.getByText(/brought back only the customer's vehicle/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Replacement stays with customer' }));
    expect(onSkipReturn).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('surfaces a server rejection', () => {
    renderSheet({ serverError: 'Mileage cannot be less than the last servicing mileage (80,000 km)' });
    expect(screen.getByText(/80,000/)).toBeTruthy();
  });
});
