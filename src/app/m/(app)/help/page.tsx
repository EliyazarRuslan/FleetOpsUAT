'use client';

import Link from 'next/link';
import GuideShell from './_components/GuideShell';

interface GuideCard {
  href: string;
  title: string;
  text: string;
  icon: React.ReactNode;
}

const ICON = 'size-6';

const CARDS: GuideCard[] = [
  {
    href: '/m/help/job',
    title: 'Do a job, step by step',
    text: 'From opening the job to Submit Job — every button, in order.',
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25Z" />
      </svg>
    ),
  },
  {
    href: '/m/help/install',
    title: 'Put FleetOps on your Home Screen',
    text: 'One tap to open, full screen like an app — iPhone and Android.',
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 1.5H8.25A2.25 2.25 0 0 0 6 3.75v16.5a2.25 2.25 0 0 0 2.25 2.25h7.5A2.25 2.25 0 0 0 18 20.25V3.75a2.25 2.25 0 0 0-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3" />
      </svg>
    ),
  },
  {
    href: '/m/help/install#alerts',
    title: 'Get a ping for every new job',
    text: 'Turn on job alerts — your phone buzzes the moment a job is assigned to you.',
    icon: (
      <svg viewBox="0 0 24 24" className={ICON} fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
      </svg>
    ),
  },
];

/** More → Help & guides. */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function HelpPage() {
  return (
    <GuideShell title="Help & guides">
      <section className="guide-hero rounded-mobile-card border px-4 py-5">
        <p className="text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-[var(--color-primary-accessible)]">FleetOps for CCRs</p>
        <p className="mt-1 text-mobile-plate font-bold text-charcoal">Everything you need, in a minute.</p>
        <p className="mt-1 text-mobile-support text-neutral-700">Short, simple guides. Open one any time from More → Help &amp; guides.</p>
      </section>
      <ul className="flex flex-col gap-3">
        {CARDS.map((c) => (
          <li key={c.href}>
            <Link href={c.href} className="interactive mobile-card flex items-center gap-3 px-4 py-4">
              <span className="guide-card-icon grid size-12 shrink-0 place-items-center rounded-full">{c.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-mobile-body font-semibold text-charcoal">{c.title}</span>
                <span className="block text-mobile-support text-neutral-600">{c.text}</span>
              </span>
              <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-neutral-400" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" />
              </svg>
            </Link>
          </li>
        ))}
      </ul>
    </GuideShell>
  );
}
