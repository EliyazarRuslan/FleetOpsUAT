/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import type { ScopePair, VehicleLookup } from '../_components/types';
import { matchWorkshop, useWorkshopAutofill } from './useWorkshopAutofill';

afterEach(cleanup);

const LIST = ['Esteem Autohaus', 'Performance Motors', 'Eurokars', 'Eurokars Habitat'];

describe('matchWorkshop', () => {
  it('uses the workshop list spelling for an entry equal ignoring case', () => {
    expect(matchWorkshop('eurokars', LIST)).toBe('Eurokars');
  });

  it('takes the one list entry that starts with the fleet text', () => {
    expect(matchWorkshop('Esteem', LIST)).toBe('Esteem Autohaus');
  });

  it('keeps the fleet text when no single entry matches', () => {
    expect(matchWorkshop('Wearnes', LIST)).toBe('Wearnes');
    expect(matchWorkshop('Euro', LIST)).toBe('Euro');
  });

  it('is empty with no fleet workshop', () => {
    expect(matchWorkshop(null, LIST)).toBe('');
    expect(matchWorkshop('  ', LIST)).toBe('');
  });
});

const lookup = (workshop: string | null): VehicleLookup => ({
  vehicleNumber: 'SNL451C',
  vehicleModel: 'BMW 318I',
  company: null,
  customerName: null,
  obuNumber: null,
  fuelType: null,
  workshop,
});

function setup(initial: ScopePair[], workshops: string[] = LIST) {
  return renderHook(
    ({ fleet, list }: { fleet: VehicleLookup | null | undefined; list: string[] }) => {
      const [pairs, setPairsState] = useState<ScopePair[]>(initial);
      useWorkshopAutofill(fleet, (u) => setPairsState(u), list);
      return { pairs, setPairsState };
    },
    { initialProps: { fleet: undefined as VehicleLookup | null | undefined, list: workshops } },
  );
}

describe('useWorkshopAutofill', () => {
  it('puts the fleet workshop in an empty first Workshop box, leaving the scope', () => {
    const h = setup([{ workshop: '', scope: 'Breakdown' }]);
    h.rerender({ fleet: lookup('Esteem'), list: LIST });
    expect(h.result.current.pairs).toEqual([{ workshop: 'Esteem Autohaus', scope: 'Breakdown' }]);
  });

  it('never overwrites a workshop the SRT typed', () => {
    const h = setup([{ workshop: 'Performance Motors', scope: '' }]);
    h.rerender({ fleet: lookup('Esteem'), list: LIST });
    expect(h.result.current.pairs[0].workshop).toBe('Performance Motors');
  });

  it('follows a new plate while the box still holds the last autofill, and clears it for an unknown plate', () => {
    const h = setup([{ workshop: '', scope: '' }]);
    h.rerender({ fleet: lookup('Esteem'), list: LIST });
    h.rerender({ fleet: lookup('Eurokars'), list: LIST });
    expect(h.result.current.pairs[0].workshop).toBe('Eurokars');
    h.rerender({ fleet: null, list: LIST });
    expect(h.result.current.pairs[0].workshop).toBe('');
  });

  it('stops following once the SRT edits the box', () => {
    const h = setup([{ workshop: '', scope: '' }]);
    h.rerender({ fleet: lookup('Esteem'), list: LIST });
    act(() => h.result.current.setPairsState([{ workshop: 'Eurokars Habitat', scope: '' }]));
    h.rerender({ fleet: lookup('Performance'), list: LIST });
    expect(h.result.current.pairs[0].workshop).toBe('Eurokars Habitat');
  });

  it('switches to the list spelling when the workshop list loads after the lookup', () => {
    const h = setup([{ workshop: '', scope: '' }], []);
    h.rerender({ fleet: lookup('Esteem'), list: [] });
    expect(h.result.current.pairs[0].workshop).toBe('Esteem');
    h.rerender({ fleet: lookup('Esteem'), list: LIST });
    expect(h.result.current.pairs[0].workshop).toBe('Esteem Autohaus');
  });

  it('touches only the first visit row', () => {
    const h = setup([{ workshop: '', scope: '' }, { workshop: '', scope: 'Repair' }]);
    h.rerender({ fleet: lookup('Esteem'), list: LIST });
    expect(h.result.current.pairs[1]).toEqual({ workshop: '', scope: 'Repair' });
  });
});
