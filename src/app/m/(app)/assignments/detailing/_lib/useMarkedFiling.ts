import { useRef } from 'react';
import { MobileApiError } from '@/lib/mobile/client';
import type { ReadingInput } from '@/lib/vehicleReadings';
import { newReadingId, type MarkedReading } from './markedReading';

/** Why a dashboard check was not saved, in words fit to show. */
export function saveErrorMessage(err: unknown): string {
  return err instanceof MobileApiError ? err.message : 'Could not save the dashboard check. Please try again.';
}

/** `refused` carries the reason; `busy` = one is already on its way. */
export type MarkedFiling = { status: 'filed' } | { status: 'refused'; message: string } | { status: 'busy' };

/**
 * Files the reading a vehicle's marking already holds (no photo), one at a
 * time: a second press while the first is still going sends nothing.
 */
export function useMarkedFiling(tag: string) {
  const filing = useRef(false);
  return async (marked: MarkedReading, send: (reading: ReadingInput) => Promise<unknown>): Promise<MarkedFiling> => {
    if (filing.current) return { status: 'busy' };
    filing.current = true;
    try {
      await send({ ...marked, clientReadingId: newReadingId() });
      return { status: 'filed' };
    } catch (err) {
      console.error(`[${tag}] the reading from the marking was not saved`, err);
      return { status: 'refused', message: saveErrorMessage(err) };
    } finally {
      filing.current = false;
    }
  };
}
