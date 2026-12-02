import type { GuideTerm } from '../_content/types';
import { uniqueAnchors } from '../_lib/anchors';

/** Words and their meanings, each with an anchor id for deep links. */
export function TermList({ terms, idPrefix = '' }: { terms: readonly GuideTerm[]; idPrefix?: string }) {
  const ids = uniqueAnchors(`${idPrefix}term`, terms.map((t) => t.term));
  return (
    <dl className="ug-terms">
      {terms.map((t, i) => (
        <div key={ids[i]} id={ids[i]} className="ug-term">
          <dt className="ug-term-name">{t.term}</dt>
          <dd className="ug-term-meaning">{t.meaning}</dd>
        </div>
      ))}
    </dl>
  );
}
