'use client';

import Dialog from '@/components/ui/Dialog';
import ErrorState from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAssessment } from '../../_lib/assessment/api';
import type { AssessmentDraft, DraftAction, Preview } from '../../_lib/assessment/draft';
import { ASSESSMENT_TITLE_ID } from '../../_lib/assessment/format';
import type { AssessmentCan, AssessmentView } from '../../_lib/assessment/types';
import { useAssessmentDraft } from '../../_lib/assessment/useAssessmentDraft';
import AssessmentControls from './AssessmentControls';
import AssessmentEvidence from './AssessmentEvidence';
import AssessmentFooter from './AssessmentFooter';
import AssessmentHeader from './AssessmentHeader';
import AssessmentLines from './AssessmentLines';
import AssessmentTotals from './AssessmentTotals';
import CustomerMissing from './CustomerMissing';
import SettlementCard from './SettlementCard';
import VehicleStatusCard from './VehicleStatusCard';

interface AssessmentDrawerProps {
  id: string | null;
  can: AssessmentCan;
  onClose: () => void;
}

interface BodyProps {
  view: AssessmentView;
  draft: AssessmentDraft;
  preview: Preview;
  dispatch: (a: DraftAction) => void;
  readOnly: boolean;
  reprice: boolean;
  can: AssessmentCan;
}

function ManagerNote({ view }: { view: AssessmentView }) {
  if (!view.options.managerNote || view.status !== 'DRAFT') return null;
  return (
    <p role="note" className="rounded-lg bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]">
      <span className="font-semibold">Sent back by a manager: </span>{view.options.managerNote}
    </p>
  );
}

/** Evidence left, pricing right (stacked under lg). */
function AssessmentBody({ view, draft, preview, dispatch, readOnly, reprice, can }: BodyProps) {
  return (
    <div className="grid grid-cols-1 gap-4 p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <AssessmentEvidence view={view} />
      <div className="flex flex-col gap-4">
        <ManagerNote view={view} />
        <CustomerMissing view={view} draft={draft} dispatch={dispatch} readOnly={readOnly} />
        <AssessmentControls view={view} draft={draft} dispatch={dispatch} readOnly={readOnly} />
        <AssessmentLines view={view} preview={preview} dispatch={dispatch} readOnly={readOnly} />
        <AssessmentTotals preview={preview} gstRate={view.gstRate} reprice={reprice} />
        <SettlementCard view={view} />
        <VehicleStatusCard view={view} canAct={can.assess || can.send} />
      </div>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 p-6 lg:grid-cols-2" aria-hidden>
      <Skeleton className="h-72 w-full rounded-lg" />
      <Skeleton className="h-72 w-full rounded-lg" />
    </div>
  );
}

/**
 * One damage assessment (spec 2026-10-26 §7). The draft lives here so the
 * Dialog can guard every close path while there are unsaved changes.
 */
export default function AssessmentDrawer({ id, can, onClose }: AssessmentDrawerProps) {
  const { data, isLoading, isError, error, refetch } = useAssessment(id);
  const view = data && data.id === id ? data : undefined;
  const editor = useAssessmentDraft(view);
  const { draft, preview } = editor;

  return (
    <Dialog
      isOpen={id !== null}
      onClose={onClose}
      variant="drawer-right"
      size="full"
      ariaLabelledBy={ASSESSMENT_TITLE_ID}
      dirty={editor.dirty}
      className="dashboard-theme bg-[var(--color-surface)]"
    >
      <AssessmentHeader view={view} onClose={onClose} />
      <div className="flex-1 overflow-y-auto">
        {isLoading && <DrawerSkeleton />}
        {isError && <div className="p-6"><ErrorState what="this assessment" error={error} onRetry={refetch} /></div>}
        {view && draft && preview && (
          <AssessmentBody
            key={view.rowVersion}
            view={view}
            draft={draft}
            preview={preview}
            dispatch={editor.dispatch}
            readOnly={!view.editable || !can.assess}
            reprice={editor.reprice}
            can={can}
          />
        )}
      </div>
      {view && <AssessmentFooter view={view} editor={editor} can={can} onReload={() => void refetch()} />}
    </Dialog>
  );
}
