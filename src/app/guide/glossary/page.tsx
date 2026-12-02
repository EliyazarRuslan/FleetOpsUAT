import type { Metadata } from 'next';
import { PageIntro } from '../_components/PageIntro';
import { TermList } from '../_components/TermList';
import { allTerms, termLetter } from '../_content/glossary';
import { GLOSSARY_PAGE } from '../_content/pages';
import { GUIDE_MODULES } from '../_content/registry';
import type { GuideTerm } from '../_content/types';

export const metadata: Metadata = {
  title: 'Glossary · User Guide · FleetOps',
  description: GLOSSARY_PAGE.blurb,
};

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#'];

/** Letter groups in A–Z order (# last), built in one pass over the sorted terms. */
function groupByLetter(terms: readonly GuideTerm[]): readonly (readonly [string, GuideTerm[]])[] {
  const groups: Record<string, GuideTerm[]> = {};
  for (const t of terms) (groups[termLetter(t.term)] ??= []).push(t);
  return LETTERS.filter((l) => l in groups).map((l) => [l, groups[l]] as const);
}

export default function GlossaryPage() {
  const terms = allTerms(GUIDE_MODULES);
  const groups = groupByLetter(terms);
  const present = new Set(groups.map(([l]) => l));

  return (
    <div className="ug-page">
      <PageIntro kicker="Look it up" title="Glossary" lead={`${terms.length} words you will hear at work, in plain English.`} />

      <nav className="ug-az" aria-label="Jump to a letter">
        <ul className="ug-az-list">
          {LETTERS.filter((l) => l !== '#' || present.has('#')).map((l) => (
            <li key={l}>
              {present.has(l) ? (
                <a href={`#letter-${l === '#' ? 'other' : l.toLowerCase()}`} className="ug-az-link">{l}</a>
              ) : (
                <span className="ug-az-off" aria-hidden="true">{l}</span>
              )}
            </li>
          ))}
        </ul>
      </nav>

      <div className="ug-glossary">
        {groups.map(([letter, list]) => {
          const id = `letter-${letter === '#' ? 'other' : letter.toLowerCase()}`;
          return (
            <section key={letter} id={id} className="ug-letter" aria-labelledby={`${id}-h`}>
              <h2 id={`${id}-h`} className="ug-letter-h ug-display">{letter}</h2>
              <TermList terms={list} />
            </section>
          );
        })}
      </div>
    </div>
  );
}
