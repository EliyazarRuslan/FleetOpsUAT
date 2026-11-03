'use client';

import Dialog from '@/components/ui/Dialog';
import StatusBadge from '@/components/ui/StatusBadge';
import CaseHeader from '@/components/ui/case/CaseHeader';
import CaseDetail from '@/components/ui/case/CaseDetail';
import CaseSection from '@/components/ui/case/CaseSection';
import CaseHistory from '@/components/ui/case/CaseHistory';
import CaseAttachments from '@/components/ui/case/CaseAttachments';
import { useJobJourney } from '@/components/ui/case/useJobJourney';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import ClaimAllowanceCard from '@/app/(dashboard)/command-center/_components/ClaimAllowanceCard';
import { photoCaptionMap, withChecklistCaptions } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import RecoveryTermLabel from '@/components/recoveries/RecoveryTermLabel';
import VehicleOutcomeCard from '@/components/recoveries/VehicleOutcomeCard';
import { fmtDateTime } from '@/lib/format/date';
import { completedJobFields } from '../_lib/completedFields';
import { recoveryCrew } from '../_lib/format';
import type { CompletedRecovery } from '../_lib/types';

interface CompletedCaseDrawerProps {
  /** The job open in the drawer; null keeps it closed. */
  row: CompletedRecovery | null;
  onClose: () => void;
  onReopen: (id: string) => void;
  reopening: boolean;
}

function DrawerHeader({ row: r, onReopen, reopening }: { row: CompletedRecovery; onReopen: () => void; reopening: boolean }) {
  const crew = recoveryCrew(r);
  return (
    <CaseHeader
      eyebrow="Completed recovery"
      plate={r.vehicle_number}
      model={r.vehicle_model}
      status={<StatusBadge tone="success" size="sm">Completed</StatusBadge>}
      meta={
        <span className="text-xs text-neutral-600">
          {fmtDateTime(r.completed_at, 'Completion time not recorded')}
          {crew !== '—' && <> · <RecoveryTermLabel term="SRT" />: {crew}</>}
        </span>
      }
      primaryAction={{
        label: reopening ? 'Reopening…' : 'Reopen job',
        onClick: onReopen,
        loading: reopening,
        title: 'Sends the job back to the Command Center board',
      }}
    />
  );
}

function CompletedJourney({ jobId }: { jobId: string }) {
  const journey = useJobJourney(jobId);
  return <CaseHistory title="History" events={journey.events} loading={journey.loading} error={journey.error} onRetry={journey.retry} />;
}

/** Body of a completed recovery job — the same case layout as a live Recoveries case. */
function CompletedCaseBody({ row: r }: { row: CompletedRecovery }) {
  return (
    <CaseDetail>
      <VehicleOutcomeCard outcome={r.vehicle_outcome} recordedBy={r.outcome_by} recordedAt={r.outcome_at} />
      <CaseSection title="Job" fields={completedJobFields(r)} />
      <CaseAttachments
        urls={r.photo_urls}
        captions={withChecklistCaptions(photoCaptionMap(r.workshop_scopes), r.checklist_photos)}
        label={`${r.vehicle_number ?? 'Job'} attachments`}
        emptyText="No photos or documents on this job."
      />
      <CaseSection title="SRT progress">
        <ScopeProgress jobId={r.id} workshopScopes={r.workshop_scopes} />
      </CaseSection>
      <ClaimAllowanceCard jobId={r.id} jobLabel={r.detail_id ?? undefined} className="bg-surface-raised" />
      <CompletedJourney jobId={r.id} />
    </CaseDetail>
  );
}

/**
 * A completed recovery job as a right-side drawer — CaseHeader, CaseSection,
 * CaseAttachments and CaseHistory, like the Recoveries case drawer.
 */
export default function CompletedCaseDrawer({ row, onClose, onReopen, reopening }: CompletedCaseDrawerProps) {
  return (
    <Dialog
      isOpen={row !== null}
      onClose={onClose}
      variant="drawer-right"
      className="sm:max-w-3xl"
      ariaLabel={row ? `Completed recovery ${row.vehicle_number ?? ''}`.trim() : 'Completed recovery'}
      header={row ? <DrawerHeader row={row} onReopen={() => onReopen(row.id)} reopening={reopening} /> : null}
    >
      {row && <CompletedCaseBody row={row} />}
    </Dialog>
  );
}
