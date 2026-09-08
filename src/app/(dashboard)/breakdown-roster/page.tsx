'use client';

import { Suspense, useEffect, useState } from 'react';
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
  const urlTab = resolveTab(searchParams.get('tab'));
  const urlMonth = resolveMonth(searchParams.get('month'), currentMonth);
  // Local state is the source of truth (same as /fleet). Driving the strip
  // only from useSearchParams left clicks dead when App Router replace hung
  // inside the overflow-locked dashboard shell.
  const [tab, setTab] = useState<TabKey>(urlTab);
  const [month, setMonth] = useState(urlMonth);
  const { canDo } = useModulePermissions(MODULE);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- back/forward + deep-link sync; no-op when already on the URL tab
    setTab((current) => (current === urlTab ? current : urlTab));
  }, [urlTab]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- back/forward + deep-link sync; no-op when already on the URL month
    setMonth((current) => (current === urlMonth ? current : urlMonth));
  }, [urlMonth]);

  const go = (next: { tab?: TabKey; month?: string }) => {
    const nextTab = next.tab ?? tab;
    const nextMonth = next.month ?? month;
    setTab(nextTab);
    setMonth(nextMonth);
    router.replace(buildRosterUrl({ tab: nextTab, month: nextMonth }), { scroll: false });
  };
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
