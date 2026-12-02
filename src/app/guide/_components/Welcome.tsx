'use client';

import Link from 'next/link';
import { GUIDE_MODULES } from '../_content/registry';
import { BASICS_PAGE, GLOSSARY_PAGE } from '../_content/pages';
import { firstName } from '../_lib/names';
import { ModuleCard } from './ModuleCard';
import { useGuideAccess } from './useGuideAccess';

/** A short first-day list gets the Show all shortcut. */
const FEW_MODULES = 2;

export function WelcomeHero() {
  const { name } = useGuideAccess();
  const first = firstName(name);
  return (
    <header className="ug-hero">
      <div className="ug-hero-inner">
        <p className="ug-hero-kicker">FleetOps User Guide · Day one</p>
        <h1 className="ug-hero-title ug-display">
          {first ? (
            <>
              Welcome to FleetOps,{' '}
              <span className="ug-hero-name">{first}.</span>
            </>
          ) : (
            'Welcome to FleetOps.'
          )}
        </h1>
        <p className="ug-hero-promise">Every job, vehicle and claim lives here. This guide shows you around in ten minutes.</p>
        <div className="ug-hero-actions">
          <Link href={BASICS_PAGE.path} className="ug-btn ug-btn-gold">
            Start with the basics
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 10h11m-4-4 4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <Link href={GLOSSARY_PAGE.path} className="ug-btn ug-btn-ghost">Look up a word</Link>
        </div>
      </div>
      <svg className="ug-hero-art" viewBox="0 0 320 320" fill="none" aria-hidden="true">
        <circle cx="160" cy="160" r="150" />
        <circle cx="160" cy="160" r="104" />
        <circle cx="160" cy="160" r="58" />
        <path d="M160 10v300M10 160h300" />
        <circle className="ug-hero-art-dot" cx="264" cy="160" r="9" />
        <circle className="ug-hero-art-dot" cx="160" cy="56" r="6" />
      </svg>
    </header>
  );
}

function ShowAllNote({ count }: { count: number }) {
  const { setShowAll } = useGuideAccess();
  const none = GUIDE_MODULES.length === 0;
  const text = count === 0
    ? 'Your menu has no modules with a guide yet.'
    : 'Your menu has only a few modules. Curious what the rest of FleetOps does?';
  if (none) return <p className="ug-note">Module guides are on their way. Start with the basics for now.</p>;
  return (
    <div className="ug-note ug-note-cta">
      <p>{text}</p>
      <button type="button" className="ug-btn ug-btn-dark" onClick={() => setShowAll(true)}>
        Show all modules
      </button>
    </div>
  );
}

export function FirstDay() {
  const { modules, showAll } = useGuideAccess();
  const few = !showAll && modules.length <= FEW_MODULES;
  return (
    <section className="ug-firstday" aria-labelledby="ug-firstday-h">
      <p className="ug-kicker">{showAll ? 'Every module' : 'Your menu'}</p>
      <h2 id="ug-firstday-h" className="ug-h2 ug-display">Your first day</h2>
      <p className="ug-section-lead">
        {showAll
          ? 'All modules, in sidebar order. Some may not be in your menu.'
          : 'These are the modules in your menu, in sidebar order. Start at the top.'}
      </p>
      {modules.length > 0 ? (
        <ul className="ug-cards">
          {modules.map((m, i) => (
            <li key={m.slug} className="ug-cards-item" data-featured={i === 0 ? 'true' : 'false'}>
              <ModuleCard module={m} featured={i === 0} />
            </li>
          ))}
        </ul>
      ) : null}
      {few ? <ShowAllNote count={modules.length} /> : null}
    </section>
  );
}
