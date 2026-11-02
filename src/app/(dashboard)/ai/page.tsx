'use client';

import { useId, useState } from 'react';
import dynamic from 'next/dynamic';
import PageHeader from '@/components/ui/PageHeader';

const AIChat = dynamic(() => import('@/components/ai/AIChat'), { ssr: false });
const AIForecast = dynamic(() => import('@/components/ai/AIForecast'), { ssr: false });
const AIMaintenance = dynamic(() => import('@/components/ai/AIMaintenance'), { ssr: false });
const AIAnomalies = dynamic(() => import('@/components/ai/AIAnomalies'), { ssr: false });

type TabId = 'anomalies' | 'forecast' | 'maintenance' | 'chat';

interface TabDef {
  id: TabId;
  label: string;
  subtitle: string;
}

const TABS: readonly TabDef[] = [
  {
    id: 'anomalies',
    label: 'Anomalies',
    subtitle: 'Unusual patterns in fleet operations flagged for review.',
  },
  {
    id: 'forecast',
    label: 'Demand Forecast',
    subtitle: 'Projected booking demand for the weeks ahead.',
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    subtitle: 'AI-prioritized service work and part needs.',
  },
  {
    id: 'chat',
    label: 'Chat',
    subtitle: 'Ask the assistant about utilization, costs, and bookings.',
  },
];

export default function AIPage() {
  const tabIdPrefix = useId();
  const [activeTab, setActiveTab] = useState<TabId>('anomalies');

  const active = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  const tabDomId = (id: TabId) => `${tabIdPrefix}-tab-${id}`;
  const panelDomId = (id: TabId) => `${tabIdPrefix}-panel-${id}`;

  return (
    <div className="flex flex-col flex-1 min-h-0 animate-fade-in gap-y-4 page-container-fluid">
      <PageHeader
        eyebrow="AI Insights"
        title="Fleet Intelligence"
        description="Anomaly detection, demand forecasting, and maintenance prioritization powered by your fleet data."
      />

      <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-neutral-200 bg-surface-raised p-3 sm:border-0 sm:bg-transparent sm:rounded-none sm:p-0">
        <div className="relative min-w-0 shrink-0 -mx-3 sm:-mx-4 md:mx-0">
          <div
            role="tablist"
            aria-label="AI Insights sections"
            className="flex gap-1 border-b border-neutral-200 overflow-x-auto snap-x scrollbar-none px-3 pr-8 sm:px-4 md:px-0 md:pr-4"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={tabDomId(tab.id)}
                  aria-selected={isActive}
                  aria-controls={panelDomId(tab.id)}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  className={`snap-start shrink-0 px-4 py-2.5 text-sm font-bold border-b-2 transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 focus-visible:ring-offset-1 ${
                    isActive
                      ? 'border-primary text-primary-accessible'
                      : 'border-transparent text-neutral-500 hover:text-neutral-700'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-surface-raised to-transparent md:hidden"
          />
        </div>

        <p className="mt-2 text-xs text-neutral-500 sm:text-sm">{active.subtitle}</p>

        <div
          role="tabpanel"
          id={panelDomId(active.id)}
          aria-labelledby={tabDomId(active.id)}
          tabIndex={0}
          className="flex-1 min-h-0 mt-4 sm:mt-6 flex flex-col focus-visible:outline-none"
        >
          {active.id === 'anomalies' && <AIAnomalies />}
          {active.id === 'forecast' && <AIForecast />}
          {active.id === 'maintenance' && <AIMaintenance />}
          {active.id === 'chat' && <AIChat />}
        </div>
      </div>
    </div>
  );
}
