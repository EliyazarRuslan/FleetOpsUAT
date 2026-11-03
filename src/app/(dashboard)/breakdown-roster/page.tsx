'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { monthSg } from '@/lib/sgTime';
import PayoutTab from './_components/PayoutTab';
import RatesTab from './_components/RatesTab';
import RosterHeaderActions from './_components/RosterHeaderActions';
import RosterTab from './_components/RosterTab';
import { ROSTER_TABS, ROSTER_TAB_ITEMS, buildRosterUrl, resolveMonth, resolveTab, type RosterTab as TabKey } from './_lib/rosterUrl';
import { useRosterEditor } from './_lib/useRosterEditor';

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
  const editor = useRosterEditor(month);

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
    // Switching tab or month ends a roster edit session (confirming first when there are unsaved edits).
    if ((nextTab !== tab || nextMonth !== month) && !editor.leave()) return;
    setTab(nextTab);
    setMonth(nextMonth);
    router.replace(buildRosterUrl({ tab: nextTab, month: nextMonth }), { scroll: false });
  };
  const description = ROSTER_TABS.find((t) => t.key === tab)?.description;
  const canEdit = canDo('edit');
  const canGenerate = canDo('generate');
  const actions = tab === 'roster' && (canEdit || canGenerate)
    ? <RosterHeaderActions month={month} editor={editor} canEdit={canEdit} canGenerate={canGenerate} />
    : undefined;

  return (
    <Page>
      <PageHeader title="Breakdown Roster" description={description} actions={actions} />
      <Tabs items={ROSTER_TAB_ITEMS} value={tab} onChange={(next) => go({ tab: next })} ariaLabel="Breakdown roster sections" />
      {tab === 'roster' && <RosterTab month={month} onMonthChange={(m) => go({ month: m })} canEdit={canEdit} editor={editor} />}
      {tab === 'rates' && <RatesTab canManage={canDo('manage-rates')} />}
      {tab === 'payout' && (
        <PayoutTab month={month} onMonthChange={(m) => go({ month: m })} canAdjust={canDo('adjust')} canExport={canDo('export')} />
      )}
    </Page>
  );
}

export default function BreakdownRosterPage() {
  return (
    <Suspense fallback={null}>
      <BreakdownRosterInner />
    </Suspense>
  );
}
