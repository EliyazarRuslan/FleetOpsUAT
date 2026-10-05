import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { brandLine, pageTitle } from '@/lib/tenant';
export const metadata: Metadata = {
  title: pageTitle('CCR/SRT Task'),
  robots: { index: false, follow: false },
};

const MOBILE_UA_RE = /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

function isMobileUserAgent(ua: string): boolean {
  if (!ua) return false;
  return MOBILE_UA_RE.test(ua);
}

export default async function RunnerLayout({ children }: { children: React.ReactNode }) {
  const h = await headers();
  const ua = h.get('user-agent') ?? '';
  const bypass =
    h.get('x-runner-bypass-mobile-check') === '1' ||
    process.env.RUNNER_ALLOW_DESKTOP === '1';
  const mobile = bypass || isMobileUserAgent(ua);

  if (!mobile) {
    return (
      <div className="min-h-[100dvh] bg-[var(--color-surface)] flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-black/5 bg-white p-6 text-center shadow-sm sm:p-8">
          <p className="font-display text-2xs font-bold uppercase tracking-eyebrow text-[var(--color-primary-dark)]">
            {brandLine('Fleet Ops')}
          </p>
          <h1 className="font-display mt-3 text-2xl font-semibold tracking-tight text-[var(--color-neutral-800)]">
            Open on your phone
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-neutral-500">
            This runner task is mobile-only. Open the WhatsApp link on the phone that received it.
          </p>
          <p className="mt-4 text-2xs uppercase tracking-section text-neutral-400">
            Connect VPN on your phone first.
          </p>
        </div>
      </div>
    );
  }

  return <div className="min-h-[100dvh] bg-[var(--color-surface)]">{children}</div>;
}
