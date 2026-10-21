import { describe, expect, it } from 'vitest';
import { comparisonText, energyText, mapsHref, newDamageText, pinToneOf } from './format';
import { EMPTY_FILTERS, filtersFromParams, filtersToParams, normalizePlateInput, pageHref, selectedIdFromParams } from './urlState';

const ID = '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60';
const params = (qs: string) => new URLSearchParams(qs);

describe('urlState', () => {
  it('parses and normalises every filter', () => {
    expect(filtersFromParams(params('plate=snb 4821k&agreement= AG-1 &from=2026-10-01&to=2026-10-21&role=CHECK_IN&newDamage=1&page=3')))
      .toEqual({ plate: 'SNB4821K', agreement: 'AG-1', from: '2026-10-01', to: '2026-10-21', role: 'CHECK_IN', newDamage: true, page: 3 });
  });

  it('drops junk values to defaults', () => {
    expect(filtersFromParams(params('from=21/10/2026&role=OTHER&newDamage=yes&page=-2'))).toEqual(EMPTY_FILTERS);
  });

  it('round-trips and omits defaults', () => {
    const f = { ...EMPTY_FILTERS, plate: 'SNB1', role: 'CHECK_OUT' as const, page: 2 };
    expect(filtersToParams(f).toString()).toBe('plate=SNB1&role=CHECK_OUT&page=2');
    expect(filtersFromParams(filtersToParams(f))).toEqual(f);
    expect(filtersToParams(EMPTY_FILTERS).toString()).toBe('');
  });

  it('builds page hrefs with the open check', () => {
    expect(pageHref(EMPTY_FILTERS, null)).toBe('/vehicle-checks');
    expect(pageHref({ ...EMPTY_FILTERS, newDamage: true }, ID)).toBe(`/vehicle-checks?newDamage=1&id=${ID}`);
  });

  it('accepts only uuid ids', () => {
    expect(selectedIdFromParams(params(`id=${ID}`))).toBe(ID);
    expect(selectedIdFromParams(params('id=../x'))).toBeNull();
    expect(normalizePlateInput(' sg x 1 ')).toBe('SGX1');
  });
});

describe('format', () => {
  it('damage + comparison text', () => {
    expect(newDamageText({ minor: 2, major: 1 })).toBe('1 major · 2 minor new');
    expect(newDamageText({ minor: 0, major: 0 })).toBeNull();
    expect(comparisonText({ fuelShortfallEighths: 2, kmDriven: 412 })).toBe('−2/8 fuel · 412 km');
    expect(comparisonText({ fuelShortfallEighths: -1, kmDriven: null })).toBe('+1/8 fuel');
    expect(comparisonText({ fuelShortfallEighths: 0, kmDriven: null })).toBeNull();
  });

  it('energy, maps link and pin tones', () => {
    expect(energyText({ energy: 'FUEL', fuelEighths: 4, batteryPct: null })).toBe('1/2 fuel');
    expect(energyText({ energy: 'EV', fuelEighths: null, batteryPct: 72 })).toBe('72% battery');
    expect(energyText({ energy: null, fuelEighths: null, batteryPct: null })).toBe('—');
    expect(mapsHref(1.3521, 103.8198)).toBe('https://www.google.com/maps?q=1.3521%2C103.8198');
    expect(pinToneOf({ status: 'NEW', severity: 'MAJOR' })).toBe('major');
    expect(pinToneOf({ status: 'PRE_EXISTING', severity: 'MAJOR' })).toBe('existing');
    expect(pinToneOf({ status: 'RESOLVED', severity: 'MINOR' })).toBe('resolved');
  });
});
