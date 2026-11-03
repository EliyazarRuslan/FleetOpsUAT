'use client';

import { useUnmatchedLookups } from './lookupDrafts';
import { submitHintText } from './missingFields';

interface SubmitHintProps {
  /** Labels from `useMissingFields`. Renders nothing when empty. */
  missing: readonly string[];
  /** Put the same id in the submit button's aria-describedby. */
  id?: string;
  className?: string;
}

/**
 * "Missing: Plate, Workshop" next to a disabled submit button, so a greyed
 * button always says why. Pair with `useMissingFields`. Inside a dialog, a
 * lookup holding text that matches nothing reads "Pick a plate from the list"
 * instead of being listed as missing.
 */
export default function SubmitHint({ missing, id, className }: SubmitHintProps) {
  const text = submitHintText(missing, useUnmatchedLookups());
  return (
    <p id={id} aria-live="polite" className={`text-xs text-neutral-500 ${className ?? ''}`}>
      {text}
    </p>
  );
}
