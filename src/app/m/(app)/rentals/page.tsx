'use client';

import Link from 'next/link';
import MobileHeader from '@/components/mobile/MobileHeader';

/**
 * Rentals landing — two primary actions (check a vehicle out to a customer, or
 * check one back in) plus a short reminder of what each flow captures. Each
 * action routes to a dedicated form where the runner types the vehicle number.
 */

interface ActionCardProps {
  href: string;
  title: string;
  description: string;
  tone: 'out' | 'in';
  icon: React.ReactNode;
}

function ActionCard({ href, title, description, tone, icon }: ActionCardProps) {
  const accent =
    tone === 'out'
      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
      : 'border-emerald-300 bg-emerald-50 text-emerald-700';

  return (
    <Link
      href={href}
      className="group flex items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-md active:translate-y-0"
    >
      <span
        className={`flex size-14 shrink-0 items-center justify-center rounded-xl border ${accent}`}
        aria-hidden
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-neutral-900">{title}</span>
        <span className="mt-0.5 block text-sm text-neutral-500">{description}</span>
      </span>
      <svg
        className="size-5 shrink-0 text-neutral-300 transition-colors group-hover:text-neutral-500"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </Link>
  );
}

export default function RentalsLandingPage() {
  return (
    <div className="flex flex-1 flex-col">
      <MobileHeader title="Rentals" subtitle="Vehicle check-out & check-in" />

      <div className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
        <div className="flex flex-col gap-4">
          <ActionCard
            href="/m/rentals/check-out"
            title="Check Out"
            description="Hand a vehicle to a customer"
            tone="out"
            icon={
              <svg className="size-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 8l4 4m0 0l-4 4m4-4H7m6-9H6a2 2 0 00-2 2v14a2 2 0 002 2h7" />
              </svg>
            }
          />
          <ActionCard
            href="/m/rentals/check-in"
            title="Check In"
            description="Receive a returned vehicle"
            tone="in"
            icon={
              <svg className="size-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 9h2a2 2 0 002-2V5a2 2 0 00-2-2h-2" />
              </svg>
            }
          />
        </div>

        <div className="mt-8 rounded-xl border border-[var(--color-warm-border)] bg-white/60 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
            What you&apos;ll record
          </p>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-neutral-600">
            <li className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Vehicle number, mileage, and fuel level
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Condition checklist and any damage notes
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--color-primary)]" aria-hidden />
              Photos and the customer&apos;s confirmation
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
