import { RECOVERY_TERMS, type RecoveryTerm } from './recoveryTerms';

/** A crew term with its one definition as a tooltip (and for screen readers). */
export default function RecoveryTermLabel({ term }: { term: RecoveryTerm }) {
  const { label, definition } = RECOVERY_TERMS[term];
  return (
    <abbr title={definition} className="cursor-help no-underline decoration-dotted underline-offset-2 hover:underline">
      {label}
    </abbr>
  );
}
