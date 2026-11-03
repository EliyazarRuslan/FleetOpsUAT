import { describe, expect, it } from 'vitest';
import { EMPTY_CHECKLIST, RENTAL_MODE, checklistCount, rentalSections } from './rentalModes';

describe('rental modes — hand-out vs receive-back', () => {
  it('labels the two directions unmistakably', () => {
    expect(RENTAL_MODE['check-out'].title).toBe('Hand out');
    expect(RENTAL_MODE['check-in'].title).toBe('Receive back');
    expect(RENTAL_MODE['check-out'].submitLabel).toBe('Confirm hand-out');
    expect(RENTAL_MODE['check-in'].submitLabel).toBe('Confirm return');
    expect(RENTAL_MODE['check-out'].banner).toMatch(/OUT/);
    expect(RENTAL_MODE['check-in'].banner).toMatch(/BACK/);
  });

  it('keeps the existing endpoints', () => {
    expect(RENTAL_MODE['check-out'].endpoint).toBe('/api/mobile/rentals/check-out');
    expect(RENTAL_MODE['check-in'].endpoint).toBe('/api/mobile/rentals/check-in');
  });
});

describe('condition checklist', () => {
  it('starts with nothing ticked — no item defaults to good', () => {
    expect(Object.values(EMPTY_CHECKLIST).every((v) => v === false)).toBe(true);
    expect(checklistCount(EMPTY_CHECKLIST)).toEqual({ ticked: 0, total: 6 });
  });

  it('reports checklist progress and customer confirmation as their own steps', () => {
    const sections = rentalSections({
      vehicleNumber: 'SGP1A',
      mileage: '',
      fuelLevel: '',
      checklist: { ...EMPTY_CHECKLIST, tyres: true, body: true },
      photos: 0,
      customerName: '',
      customerConfirmed: false,
    });
    const byId = Object.fromEntries(sections.map((s) => [s.id, s]));
    expect(byId['rental-vehicle'].status).toBe('complete');
    expect(byId['rental-condition'].statusText).toBe('2 of 6 ticked');
    expect(byId['rental-condition'].status).toBe('optional');
    expect(byId['rental-customer'].statusText).toBe('Not confirmed');
  });

  it('asks for the plate when it is missing', () => {
    const s = rentalSections({
      vehicleNumber: ' ',
      mileage: '',
      fuelLevel: '',
      checklist: EMPTY_CHECKLIST,
      photos: 0,
      customerName: '',
      customerConfirmed: false,
    });
    expect(s[0].status).toBe('needs-input');
  });
});
