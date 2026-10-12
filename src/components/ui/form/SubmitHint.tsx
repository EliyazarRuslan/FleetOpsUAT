import { missingSummary } from './missingFields';

interface SubmitHintProps {
  /** Labels from `useMissingFields`. Renders nothing when empty. */
  missing: readonly string[];
  /** Put the same id in the submit button's aria-describedby. */
  id?: string;
  className?: string;
}

/**
 * "Missing: Plate, Workshop" next to a disabled submit button, so a greyed
 * button always says why. Pair with `useMissingFields`.
 */
export default function SubmitHint({ missing, id, className }: SubmitHintProps) {
  const text = missingSummary(missing);
  return (
    <p id={id} aria-live="polite" className={`text-xs text-neutral-500 ${className ?? ''}`}>
      {text}
    </p>
  );
}
