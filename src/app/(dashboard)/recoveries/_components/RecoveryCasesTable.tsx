'use client';

import { useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import SaveBar from '@/components/ui/SaveBar';
import { TH } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import JobSendToRunnerModal from '@/app/(dashboard)/command-center/_components/JobSendToRunnerModal';
import { useJobDetailEdits } from '@/app/(dashboard)/command-center/_lib/useJobDetailEdits';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import RecoveryCaseDetail from './RecoveryCaseDetail';
import CaseTableRow from './CaseTableRow';
import CaseCard from './CaseCard';
import { STICKY_FIRST, type CaseColumnLayout } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';

interface RecoveryCasesTableProps {
  cases: BreakdownCase[];
  /** Visible columns for these cases (uniform Category/Urgency hidden). */
  layout: CaseColumnLayout;
  /** Resolve the case — the page owns the mutation and its confirm prompt. */
  onCloseCase: (c: BreakdownCase) => void;
  /** Case id whose close is in flight, so only that button reflects it. */
  closingCaseId: string | null;
}

/** Lists whose rows move when an expanded source job is edited. */
const INVALIDATE_KEYS: QueryKey[] = [['breakdowns'], ['detailing']];

/**
 * Open recovery cases as one flat jobs table — no slot grouping. A row expands
 * into the case detail, which carries the board's own job detail panel when
 * the case was replicated from a detailing job. Cards below md.
 */
export default function RecoveryCasesTable({ cases, layout, onCloseCase, closingCaseId }: RecoveryCasesTableProps) {
  const queryClient = useQueryClient();
  // One case expanded at a time, same as the planner's panels.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);

  // Inline edits inside the expanded panel autosave through the same staged
  // buffer the planner uses; the optimistic write lands on the by-id query
  // that feeds the panel.
  const staging = useJobDetailEdits(INVALIDATE_KEYS);
  const handleSave = staging.stage;
  const refreshCases = () => queryClient.invalidateQueries({ queryKey: ['breakdowns'] });

  const rowProps = (c: BreakdownCase) => {
    const expanded = expandedId === c.id;
    return {
      breakdownCase: c,
      expanded,
      closing: closingCaseId === c.id,
      onToggle: () => setExpandedId(expanded ? null : c.id),
      onCloseCase,
      detail: expanded ? (
        <RecoveryCaseDetail breakdownCase={c} handleSave={handleSave} setSendTarget={setSendTarget} onCaseChanged={refreshCases} />
      ) : null,
    };
  };

  return (
    <>
      <SaveBar count={staging.count} saving={staging.saving} error={staging.error} onSave={staging.save} />
      {/* Mobile card view */}
      <div className="card divide-y divide-neutral-100 overflow-hidden md:hidden">
        {cases.map((c) => (
          <CaseCard key={c.id} {...rowProps(c)} showCategory={layout.showCategory} showUrgency={layout.showUrgency} />
        ))}
      </div>

      {/* Desktop table (md+): one scroll container; only the Vehicle column is
          sticky and every cell carries an opaque background beneath it. */}
      <div className="card hidden overflow-hidden md:block">
        <div className="rt-scroll" role="region" aria-label="Open recovery cases" tabIndex={0}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-warm-border)]">
                {layout.columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={cn(TH, 'bg-[var(--color-muted-bg)]', col.className, col.key === 'vehicle' && STICKY_FIRST)}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {cases.map((c) => (
                <CaseTableRow key={c.id} {...rowProps(c)} columns={layout.columns} stackUrgency={layout.stackUrgency} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {sendTarget && (
        <JobSendToRunnerModal
          target={sendTarget}
          handleSave={handleSave}
          onClose={() => setSendTarget(null)}
        />
      )}
    </>
  );
}
