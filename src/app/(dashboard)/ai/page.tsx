'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import PageHeader from '@/components/ui/PageHeader';

const AIChat = dynamic(() => import('@/components/ai/AIChat'), { ssr: false });
const AIForecast = dynamic(() => import('@/components/ai/AIForecast'), { ssr: false });
const AIMaintenance = dynamic(() => import('@/components/ai/AIMaintenance'), { ssr: false });
const AIAnomalies = dynamic(() => import('@/components/ai/AIAnomalies'), { ssr: false });

const tabs = ['Chat', 'Demand Forecast', 'Maintenance', 'Anomalies'];

const tabSubtitles: Record<string, string> = {
  Chat: 'Ask the assistant about utilization, costs, and bookings.',
  'Demand Forecast': 'Projected booking demand for the weeks ahead.',
  Maintenance: 'AI-prioritized service work and part needs.',
  Anomalies: 'Unusual patterns in fleet operations flagged for review.',
};

export default function AIPage() {
  const [activeTab, setActiveTab] = useState('Chat');

  return (
    <div className="flex flex-col flex-1 min-h-0 animate-fade-in page-container-fluid">
      <PageHeader eyebrow="Admin" title="AI Insights" className="mb-3 sm:mb-4" />

      <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-neutral-200 bg-white p-3 sm:border-0 sm:bg-transparent sm:rounded-none sm:p-0">
        <div className="relative min-w-0 shrink-0 -mx-3 sm:-mx-4 md:mx-0">
          <div className="flex gap-1 border-b border-neutral-200 overflow-x-auto snap-x scrollbar-none px-3 pr-8 sm:px-4 md:px-0 md:pr-4">
            {tabs.map(tab => (
              <button key={tab} onClick={() => setActiveTab(tab)}
                className={`snap-start flex-shrink-0 px-4 py-2.5 text-sm font-bold border-b-2 transition-colors min-h-[44px] ${activeTab === tab ? 'border-primary text-primary' : 'border-transparent text-neutral-500 hover:text-neutral-700'}`}>
                {tab}
              </button>
            ))}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent md:hidden"
          />
        </div>

        <p className="mt-2 text-xs text-neutral-500 sm:text-sm">
          {tabSubtitles[activeTab]}
        </p>

        <div className="flex-1 min-h-0 mt-4 sm:mt-6 flex flex-col">
          {activeTab === 'Chat' && <AIChat />}
          {activeTab === 'Demand Forecast' && <AIForecast />}
          {activeTab === 'Maintenance' && <AIMaintenance />}
          {activeTab === 'Anomalies' && <AIAnomalies />}
        </div>
      </div>
    </div>
  );
}
