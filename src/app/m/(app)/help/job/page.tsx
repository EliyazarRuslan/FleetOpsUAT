'use client';

import GuideShell from '../_components/GuideShell';
import StepList from '../_components/StepList';
import { JOB_GUIDE, JOB_GUIDE_TIPS } from '../_lib/guides';

/** Running step numbers across sections (1, 2 | 3, 4, …). */
const SECTION_STARTS: number[] = [];
let nextStep = 1;
for (const section of JOB_GUIDE) {
  SECTION_STARTS.push(nextStep);
  nextStep += section.steps.length;
}

/** Help → Do a job, step by step. */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata in layout
export default function JobGuidePage() {
  return (
    <GuideShell title="Do a job" subtitle="The whole visit, in order. The big button at the bottom of a job always shows the next step.">
      {JOB_GUIDE.map((section, i) => (
        <section key={section.heading} aria-labelledby={`guide-s${i}`} className="mobile-card px-4 py-4">
          <h2 id={`guide-s${i}`} className="mb-3 text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">{section.heading}</h2>
          <StepList steps={section.steps} start={SECTION_STARTS[i]} />
        </section>
      ))}
      <section aria-labelledby="guide-tips" className="guide-hero rounded-mobile-card border px-4 py-4">
        <h2 id="guide-tips" className="mb-2 text-mobile-body font-semibold text-charcoal">Good to know</h2>
        <ul className="flex flex-col gap-3">
          {JOB_GUIDE_TIPS.map((tip) => (
            <li key={tip.title}>
              <p className="text-mobile-support font-semibold text-charcoal">{tip.title}</p>
              <p className="text-mobile-support text-neutral-700">{tip.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </GuideShell>
  );
}
