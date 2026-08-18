'use client';

import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import TimesheetTab from '@/components/incentives/TimesheetTab';
import RunnerClaimsTab from '@/components/incentives/RunnerClaimsTab';
import BreakdownClaimsTab from '@/components/incentives/BreakdownClaimsTab';
import LedgerTab from '@/components/incentives/LedgerTab';
import IncentiveSummaryTab from '@/components/incentives/IncentiveSummaryTab';
import JobStatementTab from '@/components/incentives/JobStatementTab';

type Tab = 'timesheet' | 'runner_claims' | 'breakdown_claims' | 'ledger' | 'summary' | 'job_statement';

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`interactive -mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
        active
          ? 'border-[var(--color-primary)] text-[var(--color-neutral-800)]'
          : 'border-transparent text-neutral-500 hover:text-neutral-700'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Incentives — tab host only. Each tab component owns its data fetching and
 * actions (the page-level fetch/poll/table code from the pre-tab layout was
 * dead after the refactor and has been removed).
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function IncentivesPage() {
  const { canDo } = useModulePermissions('incentives');
  const [activeTab, setActiveTab] = useState<Tab>('timesheet');

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Finance"
        title="Incentives"
        description={
          activeTab === 'timesheet'
            ? 'Monthly OT + incentive timesheet from field reports'
            : activeTab === 'runner_claims'
              ? 'CCR claim approvals'
              : activeTab === 'breakdown_claims'
                ? 'SRT claim approvals'
                : activeTab === 'ledger'
                  ? 'Accrued incentive ledger'
                  : activeTab === 'job_statement'
                    ? 'Per-CCR monthly allowance statement'
                    : 'Incentive payout summary'
        }
        actions={<ExportButton items={[{ type: 'incentives', label: 'Incentives' }]} disabled={!canDo('export')} title={canDo('export') ? undefined : 'Not permitted for your role'} />}
      />

      <div className="flex gap-1 border-b border-neutral-200">
        <TabButton active={activeTab === 'timesheet'} onClick={() => setActiveTab('timesheet')}>
          Timesheet
        </TabButton>
        <TabButton active={activeTab === 'runner_claims'} onClick={() => setActiveTab('runner_claims')}>
          CCR Claims
        </TabButton>
        <TabButton active={activeTab === 'breakdown_claims'} onClick={() => setActiveTab('breakdown_claims')}>
          SRT Claims
        </TabButton>
        <TabButton active={activeTab === 'ledger'} onClick={() => setActiveTab('ledger')}>
          Ledger
        </TabButton>
        <TabButton active={activeTab === 'summary'} onClick={() => setActiveTab('summary')}>
          Summary
        </TabButton>
        <TabButton active={activeTab === 'job_statement'} onClick={() => setActiveTab('job_statement')}>
          Job Statement
        </TabButton>
      </div>

      {activeTab === 'timesheet' && <TimesheetTab />}
      {activeTab === 'runner_claims' && <RunnerClaimsTab />}
      {activeTab === 'breakdown_claims' && <BreakdownClaimsTab />}
      {activeTab === 'ledger' && <LedgerTab />}
      {activeTab === 'summary' && <IncentiveSummaryTab />}
      {activeTab === 'job_statement' && <JobStatementTab />}
    </div>
  );
}
