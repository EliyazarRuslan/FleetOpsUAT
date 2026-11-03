'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Role } from '@/types/auth';
import { isRouteDenied } from './access-rules';
import { useNavAccess } from './useVisibleNav';

/**
 * Client-side page guard for the dashboard shell. Blocks direct-URL rendering
 * of a module the policy has not granted, so the sidebar and the pages agree.
 * Server-side enforcement lives in the API routes — this is the UX layer, not
 * the security boundary. Rules live in ./access-rules.
 */
interface AccessGuardProps {
  userRoles: Role[];
  children: React.ReactNode;
}

export default function AccessGuard({ userRoles, children }: AccessGuardProps) {
  const pathname = usePathname();
  const { data } = useNavAccess();

  // Nothing is blocked until /api/me/nav resolves. A flash of "no access" on
  // every navigation would be noise, and the APIs enforce regardless.
  if (!data?.success) return <>{children}</>;

  const denied = isRouteDenied({
    pathname,
    mode: data.mode,
    granted: data.data,
    roles: userRoles,
  });

  return denied ? <NoAccessPanel /> : <>{children}</>;
}

function NoAccessPanel() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center py-16 text-center">
      <div className="card flex flex-col items-center gap-5 px-8 py-10">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-charcoal">
          <svg
            className="size-7 text-[var(--color-primary-on-dark)]"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"
            />
          </svg>
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold text-charcoal">No access to this module</h1>
          <p className="text-sm leading-relaxed text-neutral-500">
            Your account isn&apos;t granted this part of FleetOps. If you need it for your work,
            ask a System Admin to grant the module under Settings → Access Control.
          </p>
        </div>

        <Link
          href="/command-center"
          className="interactive rounded-xl bg-charcoal px-5 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          Back to Command Center
        </Link>
      </div>
    </div>
  );
}
