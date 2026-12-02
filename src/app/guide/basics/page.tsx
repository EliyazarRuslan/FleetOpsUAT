import type { Metadata } from 'next';
import Link from 'next/link';
import { BasicsArticle } from '../_components/BasicsArticle';
import { PagerLink } from '../_components/PagerLink';
import { PageIntro } from '../_components/PageIntro';
import { BASICS_PAGE, GLOSSARY_PAGE, PHONE_PAGE, WELCOME_PAGE } from '../_content/pages';

export const metadata: Metadata = {
  title: 'Basics · User Guide · FleetOps',
  description: BASICS_PAGE.blurb,
};

export default function BasicsPage() {
  return (
    <div className="ug-page">
      <PageIntro
        kicker="Start here"
        title="The basics"
        lead="Sign in, find your way around, and search for anything. Ten minutes here saves hours later."
      />

      <BasicsArticle />

      <aside className="ug-callout ug-callout-phone" aria-label="Phone app">
        <p>
          <strong>Working in the field?</strong> CCRs and SRTs do their jobs in the phone app.
        </p>
        <Link href={PHONE_PAGE.path} className="ug-btn ug-btn-gold">Read the Phone app guide</Link>
      </aside>

      <nav className="ug-pager" aria-label="More pages">
        <PagerLink href={WELCOME_PAGE.path} title={WELCOME_PAGE.title} dir="prev" />
        <PagerLink href={GLOSSARY_PAGE.path} title={GLOSSARY_PAGE.title} dir="next" />
      </nav>
    </div>
  );
}
