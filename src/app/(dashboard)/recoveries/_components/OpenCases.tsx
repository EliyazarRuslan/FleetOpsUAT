'use client';

import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import RecoveryCasesTable from './RecoveryCasesTable';
import type { CaseColumnLayout } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';

interface OpenCasesProps {
  loading: boolean;
  loadFailed: boolean;
  /** Every open case, before search/status filtering. */
  totalOpen: number;
  /** Resolved + cancelled cases in the history below. */
  closedCount: number;
  cases: BreakdownCase[];
  layout: CaseColumnLayout;
  closingCaseId: string | null;
  onCloseCase: (c: BreakdownCase) => void;
  onNew: () => void;
  onClearFilters: () => void;
}

function AllClearIcon() {
  return (
    <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

/** Open cases: spinner, "All clear", "No matches", or the case table. */
export default function OpenCases(props: OpenCasesProps) {
  const { loading, loadFailed, totalOpen, closedCount, cases } = props;
  if (loading) return <div className="flex items-center justify-center py-20"><Spinner /></div>;
  if (totalOpen === 0) {
    if (loadFailed) return null;
    return (
      <EmptyState
        tone="success"
        icon={<AllClearIcon />}
        title="All clear"
        description={<>No active recovery cases. {closedCount > 0 && `${closedCount} closed ${closedCount === 1 ? 'case' : 'cases'} in history.`}</>}
        action={<Button variant="primary" onClick={props.onNew}>+ New breakdown</Button>}
      />
    );
  }
  if (cases.length === 0) {
    return (
      <EmptyState
        compact
        title="No open cases match"
        description="Try another search or status."
        action={<Button variant="command" size="sm" onClick={props.onClearFilters}>Clear filters</Button>}
      />
    );
  }
  return (
    <RecoveryCasesTable cases={cases} layout={props.layout} onCloseCase={props.onCloseCase} closingCaseId={props.closingCaseId} />
  );
}
