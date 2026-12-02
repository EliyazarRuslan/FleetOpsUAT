import Link from 'next/link';
import { PHONE_HELP_LINKS, PHONE_RECIPES, PHONE_TOUR } from '../_content/phone';
import { RecipeList } from './RecipeList';
import { TourList } from './TourList';

/** The built-in phone guides, opened inside the phone app. */
function PhoneHelp({ print }: { print: boolean }) {
  const Heading = print ? 'h3' : 'h2';
  return (
    <aside className="ug-phonehelp" aria-labelledby={print ? 'print-phonehelp-h' : 'phonehelp-h'}>
      <div className="ug-phonehelp-head">
        <p className="ug-hero-kicker">Built into the phone app</p>
        <Heading id={print ? 'print-phonehelp-h' : 'phonehelp-h'} className="ug-phonehelp-title ug-display">
          Step-by-step guides, right where you work
        </Heading>
        <p className="ug-phonehelp-lead">
          These open in the FleetOps phone app. They are best opened on your phone, from More, then Help &amp; guides.
        </p>
      </div>
      <ul className="ug-phonehelp-list">
        {PHONE_HELP_LINKS.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="ug-phonehelp-link">
              <span className="ug-phonehelp-label">{l.label}</span>
              <span className="ug-phonehelp-note">{l.note}</span>
              <span className="ug-phonehelp-path" aria-hidden="true">{l.href}</span>
            </Link>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** The phone app guide for CCRs and SRTs. Shared by /guide/phone and print. */
export function PhoneArticle({ mode = 'page' }: { mode?: 'page' | 'print' }) {
  const print = mode === 'print';
  const Title = print ? 'h2' : 'h1';
  const Sub = print ? 'h3' : 'h2';
  const idPrefix = print ? 'phone-' : '';
  return (
    <article className="ug-module" data-mode={mode} aria-labelledby={`${idPrefix}phone-title`}>
      <header className="ug-intro">
        <p className="ug-kicker">For field staff, and the office staff who train them</p>
        <Title id={`${idPrefix}phone-title`} className="ug-intro-title ug-display">The phone app</Title>
        <p className="ug-lead">
          Field staff do their jobs on the phone: take a job, add photos, get the signature, send it. Here is how.
        </p>
      </header>

      <PhoneHelp print={print} />

      <TourList tours={PHONE_TOUR} idPrefix={idPrefix} headingLevel={print ? 3 : 2} eagerAll={print} />

      {PHONE_RECIPES.length > 0 ? (
        <section id={`${idPrefix}recipes`} className="ug-block" aria-labelledby={`${idPrefix}recipes-h`}>
          <Sub id={`${idPrefix}recipes-h`} className="ug-h2 ug-display">How do I…</Sub>
          <RecipeList recipes={PHONE_RECIPES} open={print} idPrefix={idPrefix} />
        </section>
      ) : null}
    </article>
  );
}
