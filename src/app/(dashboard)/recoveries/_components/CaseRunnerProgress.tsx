'use client';

import { useState } from 'react';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import { termDefinition } from '@/components/recoveries/recoveryTerms';

/**
 * Collapsible runner-link + mobile-dispatch feed for a breakdown case — the
 * same RunnerTimeline as the planner's job detail, keyed on the CASE id
 * (/api/runner/tokens matches on it). Collapsed by default.
 */
export default function CaseRunnerProgress({ caseId }: { caseId: string }) {
  const [collapsed, setCollapsed] = useState(true);
  const bodyId = `case-runner-progress-${caseId}`;
  return (
    <div className="rounded-lg border border-neutral-200 overflow-hidden">
      <div className={`bg-neutral-50 px-4 py-2 ${collapsed ? '' : 'border-b border-neutral-200'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          className="interactive flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
        >
          <svg className={`size-3 shrink-0 text-neutral-400 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <h4 className="text-xs font-semibold text-charcoal" title={termDefinition('SRT')}>SRT progress</h4>
        </button>
      </div>
      {!collapsed && (
        <div id={bodyId} className="px-4 py-3">
          {/* Breakdown cases carry no workshop pairs — ScopeProgress falls
              back to the raw runner timeline. */}
          <ScopeProgress jobId={caseId} />
        </div>
      )}
    </div>
  );
}
