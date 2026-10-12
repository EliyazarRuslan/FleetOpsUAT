'use client';

import Link from 'next/link';
import { useGoToSettingsSection } from '../_lib/settingsNavigation';

interface SyncJobLinkProps {
  label: string;
  enabled: boolean;
}

/** Points a sync source at the scheduled job that feeds it (Settings → Scheduled jobs). */
export default function SyncJobLink({ label, enabled }: SyncJobLinkProps) {
  const goTo = useGoToSettingsSection();
  return (
    <p className="mt-1 text-xs text-neutral-500">
      Scheduled job:{' '}
      {/* The URL keeps the deep link shareable; the Settings page switches panes in place. */}
      <Link
        href="/settings?section=scheduled-jobs"
        onClick={() => goTo('scheduled-jobs')}
        className={`font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal ${enabled ? 'text-charcoal' : 'text-[var(--status-warning-fg)]'}`}
      >
        {label} ({enabled ? 'enabled' : 'disabled'})
      </Link>
    </p>
  );
}
