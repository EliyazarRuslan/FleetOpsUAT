'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/Toast';
import { plural } from '@/lib/format/number';
import { LOADER_STEP_LABELS, sheetNameNotes, type LoaderSpec } from './loaders';

/* ----------------------------------------------------------------------------
 * LoaderGuide — the part of every Data Load card that is the same for each
 * loader: numbered steps, the exact sheet names (spaces kept, with a copy
 * button), and the last-load line. The template button sits in the card
 * header (`LoaderTemplateAction`).
 * -------------------------------------------------------------------------- */

const DOWNLOAD_ICON = (
  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
  </svg>
);

/** "Download template", opened in a new context so a half-done upload is never lost. */
export function LoaderTemplateAction({ spec }: { spec: LoaderSpec }) {
  const href = spec.template.href;
  if (!href) return null;
  return (
    <Button
      type="button"
      variant="command"
      size="sm"
      icon={DOWNLOAD_ICON}
      onClick={() => window.open(href, '_blank', 'noopener,noreferrer')}
    >
      Download template
    </Button>
  );
}

function CopySheetName({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(name);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error('[data-load] copy sheet name failed:', error);
      toast.error('Couldn’t copy the sheet name');
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`Copy sheet name ${name}`}
      className="interactive rounded-md px-1.5 py-0.5 text-xs font-medium text-[var(--color-primary-accessible)] hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function SheetNames({ spec }: { spec: LoaderSpec }) {
  return (
    <div>
      <p className="label-section">{plural(spec.sheets.length, 'Sheet name')}</p>
      {spec.sheets.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1">
          {spec.sheets.map((name) => {
            const notes = sheetNameNotes(name);
            return (
              <li key={name} className="flex flex-wrap items-center gap-2 text-sm">
                {/* whitespace-pre keeps double / trailing spaces visible inside the quotes */}
                <code className="whitespace-pre rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs text-charcoal">&ldquo;{name}&rdquo;</code>
                {notes.length > 0 && <span className="text-xs text-neutral-500">({notes.join(', ')})</span>}
                <CopySheetName name={name} />
              </li>
            );
          })}
        </ul>
      )}
      {spec.sheetNote && <p className="mt-1 text-xs text-neutral-500">{spec.sheetNote}</p>}
    </div>
  );
}

export default function LoaderGuide({ spec }: { spec: LoaderSpec }) {
  return (
    <div className="grid gap-4 rounded-lg border border-[var(--color-warm-border)] bg-white px-4 py-3 md:grid-cols-2">
      <div>
        <p className="label-section">Steps</p>
        <ol className="mt-1.5 space-y-1 text-sm text-neutral-700">
          {spec.steps.map((text, i) => (
            <li key={LOADER_STEP_LABELS[i]} className="flex gap-2">
              <span className="w-4 shrink-0 font-semibold tabular-nums text-charcoal">{i + 1}.</span>
              <span><span className="font-medium text-charcoal">{LOADER_STEP_LABELS[i]}:</span> {text}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="space-y-3">
        <SheetNames spec={spec} />
        {spec.template.note && <p className="text-xs text-neutral-500"><span className="font-medium text-neutral-700">Template:</span> {spec.template.note}</p>}
        {/* Uploads aren't logged yet (no time / uploader stored), so say so instead of guessing. */}
        <p className="text-xs text-neutral-500">Last load isn&rsquo;t recorded yet.</p>
      </div>
    </div>
  );
}
