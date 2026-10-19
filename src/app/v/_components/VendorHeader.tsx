'use client';

import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { vendorApi } from '@/lib/vendorPortal/client';
import { useVendorSession } from '../_lib/useVendorSession';
import BrandMark from './BrandMark';
import styles from './vendorShell.module.css';

/** Signed-in header: GBCR mark, the vendor's workshop name, Sign out. Hidden when signed out. */
export default function VendorHeader() {
  const { status, me } = useVendorSession();
  const router = useRouter();
  const queryClient = useQueryClient();

  const signOut = useMutation({
    mutationFn: () => vendorApi.send('POST', '/api/vendor/auth/logout', {}),
    meta: { authRedirect: false },
    onSuccess: () => {
      queryClient.clear();
      router.replace('/v/login');
    },
    onError: () => toast.error('Could not sign out. Try again.'),
  });

  if (!me || (status !== 'ready' && status !== 'must-change')) return null;

  return (
    <header className="border-b-[3px] border-primary bg-charcoal text-cream">
      <div className="mx-auto flex min-h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
        <BrandMark compact className="shrink-0" />
        <div className="flex min-w-0 items-center gap-3">
          <p className="min-w-0 text-right leading-tight">
            <span className="sr-only">Signed in for </span>
            <span className="block truncate text-mobile-support font-semibold text-cream">
              {me.vendorName ?? me.displayName}
            </span>
            <span className="hidden truncate text-mobile-label text-neutral-300 sm:block">{me.displayName}</span>
          </p>
          <button
            type="button"
            onClick={() => signOut.mutate()}
            disabled={signOut.isPending}
            className={
              'flex h-10 shrink-0 items-center gap-2 rounded-md border border-neutral-400 px-3 ' +
              'text-mobile-label font-semibold uppercase tracking-label text-cream ' +
              'transition-colors duration-150 hover:border-primary hover:bg-charcoal-light hover:text-primary ' +
              'active:bg-charcoal-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ' +
              'disabled:cursor-not-allowed disabled:opacity-60'
            }
          >
            {signOut.isPending && <span aria-hidden className={styles.spinner} />}
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
