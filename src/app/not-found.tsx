'use client';

import { useLayoutEffect } from 'react';
import { clearLook } from '@/lib/theme/dom';
import Link from 'next/link';

export default function NotFound() {
  useLayoutEffect(clearLook, []);
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-surface px-4">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-neutral-100 text-neutral-400">
          <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z" />
          </svg>
        </div>
        <h1 className="text-2xl font-semibold text-charcoal">Page not found</h1>
        <p className="mt-2 text-sm text-neutral-500">
          The page you&apos;re looking for doesn&apos;t exist or has been moved.
        </p>
        <Link
          href="/command-center"
          className="mt-6 inline-flex min-h-[40px] items-center justify-center rounded-md bg-charcoal px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          Back to Command Center
        </Link>
      </div>
    </div>
  );
}
