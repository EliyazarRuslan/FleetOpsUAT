import type { Metadata } from 'next';
import Link from 'next/link';
import { FlowDiagram } from './_components/FlowDiagram';
import { FirstDay, WelcomeHero } from './_components/Welcome';
import { BASICS_PAGE, PHONE_PAGE } from './_content/pages';

export const metadata: Metadata = {
  title: 'Welcome · User Guide · FleetOps',
  description: 'Start here: what FleetOps is, how a job flows, and your first day.',
};

const THINGS = [
  {
    title: 'Your menu fits your job',
    text: 'You only see the modules your role needs. Ask your admin if one is missing.',
    href: BASICS_PAGE.path,
    more: 'About your menu',
  },
  {
    title: 'Search finds almost anything',
    text: 'Press Ctrl K, or ⌘ K on a Mac. Type a plate, job, customer or page.',
    href: BASICS_PAGE.path,
    more: 'About search',
  },
  {
    title: 'Field work happens on the phone',
    text: 'CCRs and SRTs take jobs, photos and signatures in the phone app.',
    href: PHONE_PAGE.path,
    more: 'Phone app guide',
  },
];

function ThreeThings() {
  return (
    <section className="ug-things" aria-labelledby="ug-things-h">
      <h2 id="ug-things-h" className="ug-things-h ug-display">Three things to know</h2>
      <ol className="ug-things-list">
        {THINGS.map((t, i) => (
          <li key={t.title} className="ug-thing">
            <span className="ug-thing-num ug-display" aria-hidden="true">{i + 1}</span>
            <h3 className="ug-thing-title">{t.title}</h3>
            <p className="ug-thing-text">{t.text}</p>
            <Link href={t.href} className="ug-thing-more">{t.more}</Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function WelcomePage() {
  return (
    <div className="ug-page ug-welcome">
      <WelcomeHero />
      <FlowDiagram />
      <FirstDay />
      <ThreeThings />
    </div>
  );
}
