'use client';

import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import { useUrlEnum } from '@/hooks/useUrlState';
import DecidedApprovals from './DecidedApprovals';
import PendingApprovals from './PendingApprovals';
import { usePendingApprovals } from './usePendingApprovals';

const TAB_IDS = ['pending', 'decided'] as const;
type TabId = (typeof TAB_IDS)[number];

/** Pending inbox and the "Approved / rejected" history, tab in `?tab=`. */
export default function MyApprovalsWorkspace() {
  const [tab, setTab] = useUrlEnum<TabId>('tab', TAB_IDS, 'pending');
  const pending = usePendingApprovals();
  const pendingCount = pending.data?.data?.length;
  return (
    <Page>
      <PageHeader title="My Approvals" description="Requests awaiting your decision, and the ones you've decided" />
      <Tabs
        ariaLabel="Approvals"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'pending', label: 'Pending', count: pendingCount, countTone: 'warning' },
          { id: 'decided', label: 'Approved / rejected' },
        ]}
      />
      {tab === 'pending' ? <PendingApprovals query={pending} /> : <DecidedApprovals />}
    </Page>
  );
}
