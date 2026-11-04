'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { TEST_LABEL, TEST_TONE, TOOLS_LABEL, TOOLS_TONE } from './aiProviderTones';
import type { ProbeResultView } from './types';

/** Inline outcome of a connection test (shown inside the dialog on failure). */
export default function ProbeResultPanel({ test }: { test: ProbeResultView }) {
  const state = test.ok ? 'passed' : 'failed';
  return (
    <section
      aria-label="Connection test result"
      className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={TEST_TONE[state]} size="sm">{TEST_LABEL[state]}</StatusBadge>
        {test.ok && (
          <StatusBadge tone={TOOLS_TONE[test.supportsTools ? 'yes' : 'no']} size="sm">
            Tools {TOOLS_LABEL[test.supportsTools ? 'yes' : 'no'].toLowerCase()}
          </StatusBadge>
        )}
        <span className="text-xs text-neutral-500">{test.latencyMs} ms</span>
      </div>
      <p className="mt-2 break-words font-mono text-xs text-neutral-600">{test.message}</p>
    </section>
  );
}
