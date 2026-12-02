import type { GuideModule, GuideTerm } from './types';

/** General FleetOps words, beyond any one module. Wording follows the app's own labels. */
export const GLOSSARY_EXTRA: GuideTerm[] = [
  { term: 'CCE', meaning: 'Customer Care Executive. The office person who owns a customer and plans their jobs.' },
  { term: 'CCR', meaning: 'A field staff member who goes out on jobs: detailing visits and moving vehicles between the customer and the workshop. Uses the phone app.' },
  { term: 'SRT', meaning: 'A field staff member who attends recoveries and breakdowns on site. Uses the phone app.' },
  { term: 'Job PIC', meaning: 'The person in charge of a job. Their name sits in the Job PIC column.' },
  { term: 'RTR', meaning: 'Ready to Return. The vehicle is done and can go back to the customer.' },
  { term: 'Wait List', meaning: 'Jobs without a time slot yet. A full slot or a late booking lands here.' },
  { term: 'Slot', meaning: 'A time window on the Command Center board, like 0930 - 1000. Each slot holds a set number of jobs.' },
  { term: 'Early Job', meaning: 'A job set for an early start. The CCR earns SGD 25.00 by pressing Depart before 08:30.' },
  { term: 'Replacement vehicle', meaning: 'A vehicle lent to the customer while their own is off the road.' },
  { term: 'Voucher', meaning: 'The hand-over form for a vehicle, with photos, readings and signatures. It saves as a PDF.' },
  { term: 'Detailing', meaning: 'A field visit planned on the Command Center board, done by a CCR.' },
  { term: 'Recovery', meaning: 'Bringing a broken-down or damaged vehicle back, usually by an SRT.' },
  { term: 'Breakdown', meaning: 'A customer vehicle that stopped working on the road. You log it in Recovery & Breakdown.' },
  { term: 'Workshop scope', meaning: 'The work a visit does at a workshop, like Servicing or Tyre change. One job can hold several.' },
  { term: 'Back-To-Back', meaning: 'The replacement was not there at the Return check, so the CCR collects another car of the same customer. The replacement stays with the company until rescheduled.' },
  { term: 'Open Rental', meaning: 'Starting a rental: the vehicle goes out to the customer.' },
  { term: 'Close Rental', meaning: 'Ending a rental: the vehicle comes back from the customer.' },
];

/**
 * Every term for the glossary: GLOSSARY_EXTRA first, then each module's terms.
 * Deduped by lower-case term (the first one wins), sorted A–Z.
 */
export function allTerms(modules: readonly GuideModule[]): GuideTerm[] {
  const seen = new Set<string>();
  const merged = [...GLOSSARY_EXTRA, ...modules.flatMap((m) => m.terms)].filter((t) => {
    const key = t.term.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return merged.sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' }));
}

/** Glossary index letter for a term: A–Z, or '#' for anything else. */
export function termLetter(term: string): string {
  const c = term.trim().charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}
