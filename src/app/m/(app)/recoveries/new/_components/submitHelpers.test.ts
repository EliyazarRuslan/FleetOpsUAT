import { describe, expect, it } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import {
  FLEET_LIST_NOT_DOWNLOADED_MESSAGE,
  VEHICLE_NOT_FOUND_MESSAGE,
  CREATE_NEEDS_PLATE,
  CREATE_NEEDS_REPLACEMENT,
  CREATE_NEEDS_SCOPE,
  canSubmitRecovery,
  createBlockedReason,
  cleanScopePairs,
  offlinePlateError,
  replacementToYesNo,
  splitRecoveryError,
  type OfflinePlateCheck,
  type SubmitGate,
} from './submitHelpers';

const baseGate: SubmitGate = {
  vehicleNumber: 'SKA1234A',
  joinedScope: 'Engine check',
  replacement: 'NONE',
  otIncomplete: false,
  plateBlocked: false,
  isPending: false,
};

describe('cleanScopePairs', () => {
  it('drops blank rows and joins the remaining scopes', () => {
    const { cleanPairs, joinedScope } = cleanScopePairs([
      { workshop: '', scope: '' },
      { workshop: 'ABC Workshop', scope: 'Brake pads' },
      { workshop: '', scope: 'Alignment' },
    ]);
    expect(cleanPairs).toEqual([
      { workshop: 'ABC Workshop', scope: 'Brake pads' },
      { workshop: '', scope: 'Alignment' },
    ]);
    expect(joinedScope).toBe('Brake pads · Alignment');
  });

  it('returns an empty scope when every row is blank', () => {
    const { cleanPairs, joinedScope } = cleanScopePairs([{ workshop: '', scope: '' }]);
    expect(cleanPairs).toEqual([]);
    expect(joinedScope).toBe('');
  });
});

describe('canSubmitRecovery', () => {
  it('allows submit with a complete, valid gate — online or offline', () => {
    expect(canSubmitRecovery(baseGate)).toBe(true);
    expect(canSubmitRecovery({ ...baseGate, plateBlocked: false })).toBe(true);
  });

  it('blocks when the plate is unknown offline, even though everything else is valid', () => {
    expect(canSubmitRecovery({ ...baseGate, plateBlocked: true })).toBe(false);
  });

  it('blocks on a missing vehicle number, scope, or replacement decision', () => {
    expect(canSubmitRecovery({ ...baseGate, vehicleNumber: '  ' })).toBe(false);
    expect(canSubmitRecovery({ ...baseGate, joinedScope: '' })).toBe(false);
    expect(canSubmitRecovery({ ...baseGate, replacement: null })).toBe(false);
  });

  it('blocks on incomplete overtime or while a submit is already pending', () => {
    expect(canSubmitRecovery({ ...baseGate, otIncomplete: true })).toBe(false);
    expect(canSubmitRecovery({ ...baseGate, isPending: true })).toBe(false);
  });
});

describe('offlinePlateError', () => {
  const baseCheck: OfflinePlateCheck = {
    online: false,
    vehicleNumber: 'SKA1234A',
    hasCachedPlates: true,
    plateKnown: true,
  };

  it('tells the runner to go online once when the fleet cache was never downloaded', () => {
    expect(offlinePlateError({ ...baseCheck, hasCachedPlates: false, plateKnown: false })).toBe(
      FLEET_LIST_NOT_DOWNLOADED_MESSAGE,
    );
  });

  it('gives the same "not found" message the server would, once the cache has data', () => {
    expect(offlinePlateError({ ...baseCheck, plateKnown: false })).toBe(VEHICLE_NOT_FOUND_MESSAGE);
  });

  it('allows a plate the cache recognises', () => {
    expect(offlinePlateError(baseCheck)).toBe('');
  });

  it('never blocks while online, even with an empty cache and an unknown plate', () => {
    expect(offlinePlateError({ ...baseCheck, online: true, hasCachedPlates: false, plateKnown: false })).toBe('');
  });

  it('has nothing to say before a plate is typed', () => {
    expect(offlinePlateError({ ...baseCheck, vehicleNumber: '  ', hasCachedPlates: false })).toBe('');
  });
});

describe('replacementToYesNo', () => {
  it('maps the tri-state decision to a Yes/No radio value', () => {
    expect(replacementToYesNo(null)).toBeNull();
    expect(replacementToYesNo('NEEDED')).toBe(true);
    expect(replacementToYesNo('NONE')).toBe(false);
  });
});

describe('splitRecoveryError', () => {
  it('routes a 404 (unknown plate) to the vehicle field', () => {
    const { vehicleError, submitError } = splitRecoveryError(
      new MobileApiError(VEHICLE_NOT_FOUND_MESSAGE, 404),
    );
    expect(vehicleError).toBe(VEHICLE_NOT_FOUND_MESSAGE);
    expect(submitError).toBe('');
  });

  it('routes a duplicate-job (409) and other errors to the submit field', () => {
    const { vehicleError, submitError } = splitRecoveryError(
      new MobileApiError('This vehicle already has an open job today', 409),
    );
    expect(vehicleError).toBe('');
    expect(submitError).toBe('This vehicle already has an open job today');
  });

  it('falls back to a generic message for a non-API error', () => {
    const { submitError } = splitRecoveryError(new Error('boom'));
    expect(submitError).toBe('Could not create the job. Please try again.');
  });

  it('returns no errors when nothing failed', () => {
    expect(splitRecoveryError(null)).toEqual({ vehicleError: '', submitError: '' });
  });
});

describe('createBlockedReason', () => {
  it('names the first missing piece, in form order', () => {
    expect(createBlockedReason({ ...baseGate, vehicleNumber: ' ' }, '')).toBe(CREATE_NEEDS_PLATE);
    expect(createBlockedReason({ ...baseGate, plateBlocked: true }, VEHICLE_NOT_FOUND_MESSAGE)).toBe(VEHICLE_NOT_FOUND_MESSAGE);
    expect(createBlockedReason({ ...baseGate, joinedScope: '' }, '')).toBe(CREATE_NEEDS_SCOPE);
    expect(createBlockedReason({ ...baseGate, replacement: null }, '')).toBe(CREATE_NEEDS_REPLACEMENT);
    expect(createBlockedReason({ ...baseGate, otIncomplete: true }, '')).toMatch(/overtime start and end/);
  });

  it('agrees with canSubmitRecovery: no reason exactly when Create is allowed (pending aside)', () => {
    const gates: SubmitGate[] = [
      baseGate,
      { ...baseGate, vehicleNumber: '' },
      { ...baseGate, joinedScope: '' },
      { ...baseGate, replacement: null },
      { ...baseGate, otIncomplete: true },
      { ...baseGate, plateBlocked: true },
    ];
    for (const g of gates) {
      expect(createBlockedReason(g, 'x') === null).toBe(canSubmitRecovery(g));
    }
  });
});
