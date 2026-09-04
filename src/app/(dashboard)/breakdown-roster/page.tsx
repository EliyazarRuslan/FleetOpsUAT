'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { monthSg } from '@/lib/sgTime';
import PayoutTab from './_components/PayoutTab';
import RatesTab from './_components/RatesTab';
import RosterTab from './_components/RosterTab';
import RosterTabStrip from './_components/RosterTabStrip';
import { ROSTER_TABS, buildRosterUrl, resolveMonth, resolveTab, type RosterTab as TabKey } from './_lib/rosterUrl';

const MODULE = 'breakdown-roster';

function BreakdownRosterInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [currentMonth] = useState(() => monthSg());
  const tab = resolveTab(searchParams.get('tab'));
  const month = resolveMonth(searchParams.get('month'), currentMonth);
  const { canDo } = useModulePermissions(MODULE);

  const go = (next: { tab?: TabKey; month?: string }) => router.replace(buildRosterUrl({ tab, month, ...next }));
  const description = ROSTER_TABS.find((t) => t.key === tab)?.description;

  return (
    <div className="space-y-4 animate-fade-in">
      <PageHeader eyebrow="Operations" title="Breakdown Roster" description={description} />
      <RosterTabStrip tab={tab} onChange={(next) => go({ tab: next })} />
      {tab === 'roster' && (
        <RosterTab month={month} onMonthChange={(m) => go({ month: m })} canEdit={canDo('edit')} canGenerate={canDo('generate')} />
      )}
      {tab === 'rates' && <RatesTab canManage={canDo('manage-rates')} />}
      {tab === 'payout' && (
        <PayoutTab month={month} onMonthChange={(m) => go({ month: m })} canAdjust={canDo('adjust')} canExport={canDo('export')} />
      )}
    </div>
  );
}

export default function BreakdownRosterPage() {
  return (
    <Suspense fallback={null}>
      <BreakdownRosterInner />
    </Suspense>
  );
}
