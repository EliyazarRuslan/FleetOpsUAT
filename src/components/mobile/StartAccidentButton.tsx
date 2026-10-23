'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/ui/Button';
import { accidentReportRoute } from '@/lib/mobile/routes';
import { accidentSasEnabledInBrowserBundle } from '@/lib/accidents/flag';
import { startStatement, type StartOrigin } from '@/lib/accidents/mobile/sync';

interface StartAccidentButtonProps {
  origin: StartOrigin;
  /** `header`: compact text button for MobileHeader's trailing slot. */
  variant?: 'header' | 'action';
  hint?: string;
}

/**
 * "Report accident" — starts a SAS statement for this job / recovery (now or
 * in the offline queue) and opens it. Renders nothing while the accident
 * flag is off.
 */
export default function StartAccidentButton({ origin, variant = 'action', hint }: StartAccidentButtonProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!accidentSasEnabledInBrowserBundle()) return null;

  async function start() {
    setBusy(true);
    setError('');
    try {
      const { ref } = await startStatement(origin);
      router.push(accidentReportRoute(ref));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the accident report.');
      setBusy(false);
    }
  }

  if (variant === 'header') {
    return (
      <Button variant="ghost" size="md" className="min-h-11 shrink-0 px-2 text-mobile-support font-semibold" onClick={() => void start()} disabled={busy} title={error || undefined}>
        {busy ? 'Starting…' : 'Report accident'}
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Button variant="command" size="lg" className="w-full" onClick={() => void start()} disabled={busy}>
        {busy ? 'Starting…' : 'Accident report'}
      </Button>
      <p className="px-1 text-mobile-support text-neutral-600">{error || hint || 'Fill the accident statement with the driver and get it signed.'}</p>
    </div>
  );
}
