import { useCallback, useState } from 'react';
import type { ReadingRole } from '@/lib/vehicleReadings';

/** Card fields the per-visit reading state reads (absent on older cached cards). */
interface ReadingSeqCardFields {
  customerReadVisitSeqs?: number[];
  replacementStartVisitSeqs?: number[];
}

interface ReadingSeqs { customer: number[]; replacementStart: number[] }

/**
 * Which vehicle the visit Start reads, and what each visit has already had
 * read. Keyed on the pair's stable seq (0 = legacy job without pairs) so
 * advancing to the next visit in-page starts it unread. Kept out of the page
 * so the page stays the owner of the Start *flow* only.
 * Specs: 2026-10-01-start-vehicle-choice, 2026-10-01-collected-delivered-readings.
 */
export function useStartVehicle(visitSeq: number | null | undefined) {
  const seq = visitSeq ?? 0;
  const visit = visitSeq ?? null;
  const [role, setRole] = useState<ReadingRole>('USER');
  const [pickerOpen, setPickerOpen] = useState(false);
  // This session's Start: which vehicle, for which visit.
  const [startedWith, setStartedWith] = useState<{ seq: number; role: ReadingRole } | null>(null);
  // From the card: visits already holding a customer reading / whose Start read the replacement.
  const [seqs, setSeqs] = useState<ReadingSeqs>({ customer: [], replacementStart: [] });

  const hydrate = useCallback((card: ReadingSeqCardFields) => {
    setSeqs({ customer: card.customerReadVisitSeqs ?? [], replacementStart: card.replacementStartVisitSeqs ?? [] });
  }, []);

  const startedThisVisitWith = (r: ReadingRole) => startedWith?.seq === seq && startedWith.role === r;

  return {
    /** The vehicle the Start sheet currently reads. */
    role,
    /** The current visit's stable pair seq (null on a legacy job without pairs). */
    visitSeq: visit,
    pickerOpen,
    closePicker: () => setPickerOpen(false),
    hydrate,
    /** Start pressed: open the picker when the CCR must choose, else read the one vehicle Start reads. */
    begin(reading: 'customer' | 'choose' | 'replacement', openSheet: () => void) {
      if (reading === 'choose') return setPickerOpen(true);
      setRole(reading === 'replacement' ? 'REPLACEMENT' : 'USER');
      openSheet();
    },
    /** Picker choice made → the Start sheet opens for that vehicle. */
    pick(r: ReadingRole, openSheet: () => void) {
      setRole(r);
      setPickerOpen(false);
      openSheet();
    },
    /** A Start was sent or queued for this visit; only one carrying a check counts as a reading. */
    recordStart(withCheck: boolean) {
      if (withCheck) setStartedWith({ seq, role });
    },
    /** This visit already has a customer-vehicle reading (card, or this session's Start). */
    customerRead: startedThisVisitWith('USER') || seqs.customer.includes(seq),
    /** This visit's Start read the replacement (card, or this session's Start). */
    replacementReadAtStart: startedThisVisitWith('REPLACEMENT') || seqs.replacementStart.includes(seq),
  };
}
