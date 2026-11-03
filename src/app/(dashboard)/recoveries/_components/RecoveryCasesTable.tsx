'use client';

import { useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import SaveBar from '@/components/ui/SaveBar';
import { TH } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import JobSendToRunnerModal from '@/app/(dashboard)/command-center/_components/JobSendToRunnerModal';
import { useJobDetailEdits } from '@/app/(dashboard)/command-center/_lib/useJobDetailEdits';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import RecoveryTermLabel from '@/components/recoveries/RecoveryTermLabel';
import CaseDrawer from './CaseDrawer';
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

/** Lists whose rows move when a source job in the drawer is edited. */
const INVALIDATE_KEYS: QueryKey[] = [['breakdowns'], ['detailing']];


/**
 * Open recovery cases as one flat jobs table — no slot grouping. A row opens
 * the case detail in a right-side drawer (outside the horizontal scroller, so
 * its actions are never off-screen); the drawer carries the board's own job
 * detail panel when the case was replicated from a detailing job. Cards below md.
 */
export default function RecoveryCasesTable({ cases, layout, onCloseCase, closingCaseId }: RecoveryCasesTableProps) {
  const queryClient = useQueryClient();
  // One case open in the drawer at a time. Looked up from the live list, so
  // the drawer closes by itself once the case resolves and leaves it.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = cases.find((c) => c.id === selectedId) ?? null;
  const [sendTarget, setSendTarget] = useState<SendTarget | null>(null);

  // Inline edits inside the drawer autosave through the same staged
  // buffer the planner uses; the optimistic write lands on the by-id query
  // that feeds the panel.
  const staging = useJobDetailEdits(INVALIDATE_KEYS);
  const handleSave = staging.stage;
  const refreshCases = () => queryClient.invalidateQueries({ queryKey: ['breakdowns'] });

  const rowProps = (c: BreakdownCase) => ({
    breakdownCase: c,
    selected: selectedId === c.id,
    closing: closingCaseId === c.id,
    onOpen: () => setSelectedId(c.id),
    onCloseCase,
  });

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
                    {col.key === 'srt' ? <RecoveryTermLabel term="SRT" /> : col.header}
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

      <CaseDrawer
        breakdownCase={selected}
        onClose={() => setSelectedId(null)}
        handleSave={handleSave}
        setSendTarget={setSendTarget}
        onCaseChanged={refreshCases}
        onCloseCase={onCloseCase}
        closing={selected !== null && closingCaseId === selected.id}
      />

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

