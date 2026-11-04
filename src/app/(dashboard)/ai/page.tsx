'use client';

import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs, { type TabItem } from '@/components/ui/tabs';
import { useUrlEnum } from '@/hooks/useUrlState';
import Loading from './loading';

const AIForecast = dynamic(() => import('@/components/ai/AIForecast'), { ssr: false });
const AIMaintenance = dynamic(() => import('@/components/ai/AIMaintenance'), { ssr: false });
const AIAnomalies = dynamic(() => import('@/components/ai/AIAnomalies'), { ssr: false });

// Chat lives in the docked assistant (components/assistant/AssistantPanel), not here.
const TAB_IDS = ['anomalies', 'forecast', 'maintenance'] as const;
type TabId = (typeof TAB_IDS)[number];

const TABS: TabItem<TabId>[] = [
  { id: 'anomalies', label: 'Anomalies' },
  { id: 'forecast', label: 'Demand forecast' },
  { id: 'maintenance', label: 'Maintenance' },
];

const SUBTITLE: Record<TabId, string> = {
  anomalies: 'Unusual patterns in fleet operations flagged for review.',
  forecast: 'Projected work order and hire demand for the months ahead.',
  maintenance: 'Vehicles ranked by service urgency.',
};

const PANEL: Record<TabId, React.ComponentType> = {
  anomalies: AIAnomalies,
  forecast: AIForecast,
  maintenance: AIMaintenance,
};

/** AI Insights. The open tab lives in `?tab=` so a view can be shared. */
export default function AIPage() {
  // useSearchParams (via useUrlEnum) needs a Suspense boundary when prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <AIInsights />
    </Suspense>
  );
}

function AIInsights() {
  const [activeTab, setActiveTab] = useUrlEnum<TabId>('tab', TAB_IDS, 'anomalies');
  const Panel = PANEL[activeTab];

  return (
    <Page>
      <PageHeader title="AI Insights" description="Anomalies, demand forecast and maintenance priorities from your fleet data." />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Tabs items={TABS} value={activeTab} onChange={setActiveTab} ariaLabel="AI Insights sections" />
        <p className="text-sm text-neutral-500">Chat moved to the assistant button (bottom right).</p>
      </div>

      <section aria-label={TABS.find((t) => t.id === activeTab)?.label} className="space-y-4">
        <p className="text-sm text-neutral-500">{SUBTITLE[activeTab]}</p>
        <Panel />
      </section>
    </Page>
  );
}
