'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Spinner from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { loadPageImage } from '../../_lib/prefetchSigning';
import { boxPercent, type AgreementBox } from '../../_lib/agreementTypes';

interface BoxPlacement {
  box: AgreementBox;
  pageWidth: number;
  pageHeight: number;
}

interface AgreementPagesProps {
  urls: readonly string[];
  /** One-based page carrying the Hirer box. */
  signPage: number | null;
  placement: BoxPlacement | null;
  /** Only these one-based pages (e.g. just the signed page). Default: all. */
  only?: readonly number[];
  /** Object URL of the customer's signature, drawn in the box (after signing). Owned by the caller. */
  signatureUrl?: string | null;
}

/** The box (and signature) over its page, placed with CSS variables (strict CSP: no style attributes). */
function SignatureBox({ placement, signatureUrl }: { placement: BoxPlacement; signatureUrl?: string | null }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { box: { x, y, w, h }, pageWidth, pageHeight } = placement;
  // Before paint, so the box never flashes at the corner.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = boxPercent({ x, y, w, h }, pageWidth, pageHeight);
    el.style.setProperty('--sig-left', r.left);
    el.style.setProperty('--sig-top', r.top);
    el.style.setProperty('--sig-width', r.width);
    el.style.setProperty('--sig-height', r.height);
  }, [x, y, w, h, pageWidth, pageHeight]);
  return (
    <div
      ref={ref}
      data-testid="agreement-sign-box"
      className={cn(
        'absolute left-[var(--sig-left)] top-[var(--sig-top)] h-[var(--sig-height)] w-[var(--sig-width)]',
        signatureUrl ? '' : 'rounded-sm border-2 border-dashed border-[var(--color-primary)] bg-[var(--color-primary)]/10',
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- local blob of the signature just drawn */}
      {signatureUrl && <img src={signatureUrl} alt="Customer's signature" className="size-full object-contain mix-blend-multiply" />}
    </div>
  );
}

function AgreementPage({ url, n, total, placement, signatureUrl }: {
  url: string; n: number; total: number; placement: BoxPlacement | null; signatureUrl?: string | null;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Bumped by Try again, or by signal coming back, to load a page that failed.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!failed) return;
    const retry = () => { setFailed(false); setAttempt((a) => a + 1); };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [failed]);
  useEffect(() => {
    let live = true;
    let minted: string | null = null;
    loadPageImage(url).then(
      (blob) => {
        if (!live) return;
        minted = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : null;
        setSrc(minted);
      },
      (err: unknown) => {
        console.error('[agreement-signing] page image unavailable', url, err);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
      if (minted) URL.revokeObjectURL(minted);
    };
  }, [url, attempt]);
  return (
    <figure className="flex flex-col gap-1">
      <div className="relative overflow-hidden rounded-md border border-[var(--color-warm-border)] bg-white">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- authed page image held as a local blob
          <img src={src} alt={`Agreement page ${n} of ${total}`} className="block w-full" />
        ) : (
          <div className="flex aspect-[1/1.414] items-center justify-center text-mobile-support text-neutral-500">
            {failed ? (
              <span className="flex flex-col items-center gap-2">
                This page needs signal to open.
                <button
                  type="button"
                  onClick={() => { setFailed(false); setAttempt((a) => a + 1); }}
                  className="interactive min-h-11 px-3 font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2"
                >
                  Try again
                </button>
              </span>
            ) : <Spinner />}
          </div>
        )}
        {src && placement && <SignatureBox placement={placement} signatureUrl={signatureUrl} />}
      </div>
      <figcaption className="text-center text-mobile-label text-neutral-500">Page {n} of {total}</figcaption>
    </figure>
  );
}

/** The agreement as the customer reads it, the Hirer box marked on its page. */
export default function AgreementPages({ urls, signPage, placement, only, signatureUrl }: AgreementPagesProps) {
  const pages = urls.map((url, i) => ({ url, n: i + 1 })).filter(({ n }) => !only || only.includes(n));
  return (
    <div className="flex flex-col gap-4">
      {pages.map(({ url, n }) => (
        <AgreementPage
          key={url}
          url={url}
          n={n}
          total={urls.length}
          placement={n === signPage ? placement : null}
          signatureUrl={n === signPage ? signatureUrl : null}
        />
      ))}
    </div>
  );
}
