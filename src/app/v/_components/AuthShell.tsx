import type { CSSProperties, ReactNode } from 'react';
import { TENANT } from '@/lib/tenant';
import BrandMark from './BrandMark';
import styles from './vendorShell.module.css';
import { CspDiv, CspH1, CspLi, CspP } from '@/components/security/Csp';

/** The four entries every job moves through — the ledger stub on the hero panel. */
const LEDGER_STEPS = ['Quote written', 'Approved by Goldbell', 'Work authorised', 'Ready to Return'] as const;

const step = (n: number) => ({ '--reveal-step': n }) as CSSProperties;

interface AuthShellProps {
  eyebrow: string;
  headline: string;
  lede: string;
  /** Show the brand mark in the panel (off when the signed-in header already shows it). */
  showMark?: boolean;
  children: ReactNode;
}

/**
 * Split "workshop ledger" frame for the sign-in and password screens: a ruled
 * charcoal panel (compact top band on phones, left column from 1024px) beside
 * a cream work surface holding the form card.
 */
export default function AuthShell({ eyebrow, headline, lede, showMark = true, children }: AuthShellProps) {
  return (
    <div className="grid flex-1 grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section
        aria-label={`${TENANT.name} vendor portal`}
        className={`${styles.ledger} flex flex-col px-5 py-6 pl-14 sm:px-8 sm:pl-16 lg:min-h-full lg:px-12 lg:py-12 lg:pl-28`}
      >
        {showMark && <BrandMark className={styles.reveal} />}
        <div className={`${showMark ? 'mt-6' : ''} lg:mt-auto lg:max-w-md`}>
          <CspP
            className={`${styles.reveal} text-mobile-label font-semibold uppercase tracking-eyebrow text-primary`}
            style={step(1)}
          >
            {eyebrow}
          </CspP>
          <CspH1
            className={`${styles.reveal} mt-2 font-display text-3xl font-medium leading-tight tracking-tight text-cream lg:text-5xl`}
            style={step(2)}
          >
            {headline}
          </CspH1>
          <CspP
            className={`${styles.reveal} mt-3 hidden max-w-sm text-mobile-body text-neutral-300 sm:block`}
            style={step(3)}
          >
            {lede}
          </CspP>
        </div>
        <ol aria-label="How a job moves" className="mt-10 hidden font-mono text-mobile-support tabular-nums lg:block">
          {LEDGER_STEPS.map((label, i) => (
            <CspLi key={label} className={`${styles.reveal} ${styles.stubRow}`} style={step(4 + i)}>
              <span className="text-primary">{String(i + 1).padStart(2, '0')}</span>
              <span className="flex items-baseline font-sans text-neutral-300">
                {label}
                <span aria-hidden className={`${styles.leader} flex-1`} />
              </span>
              <span aria-hidden className="size-3 border border-neutral-400" />
            </CspLi>
          ))}
        </ol>
        <p className="mt-10 hidden text-mobile-label uppercase tracking-label text-neutral-400 lg:block">
          {TENANT.tradingName}
        </p>
      </section>

      <div className="flex items-start justify-center px-4 py-8 sm:px-8 sm:py-12 lg:items-center lg:py-16">
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}

/** White form card with the ledger's double heading rule. */
export function FormCard({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <CspDiv className={`${styles.formCard} ${styles.reveal} px-5 pb-6 pt-8 sm:px-8 sm:pb-8 sm:pt-10`} style={step(2)}>
      <h2 className="font-display text-xl font-medium leading-tight text-charcoal">{title}</h2>
      {intro && <p className="mt-2 text-mobile-support text-neutral-600">{intro}</p>}
      <div className="mt-6">{children}</div>
    </CspDiv>
  );
}
