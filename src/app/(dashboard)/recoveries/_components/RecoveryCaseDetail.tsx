'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import PhotoUpload from '@/components/ui/PhotoUpload';
import CaseDetail from '@/components/ui/case/CaseDetail';
import CaseSection from '@/components/ui/case/CaseSection';
import CaseHistory from '@/components/ui/case/CaseHistory';
import CaseAttachments from '@/components/ui/case/CaseAttachments';
import type { CaseField } from '@/components/ui/case/caseFields';
import type { CaseEditApi } from '@/components/ui/case/useCaseEdit';
import { mergeHistory } from '@/components/ui/case/historyEvents';
import { useJobJourney } from '@/components/ui/case/useJobJourney';
import SrtFormModal from '@/components/recoveries/SrtFormModal';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import { timeAgo } from '@/lib/breakdownTone';
import { fmtDateTime } from '@/lib/format/date';
import { statusLabel } from '@/lib/status/statusTone';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { termDefinition } from '@/components/recoveries/recoveryTerms';
import CaseReplacementControls from './CaseReplacementControls';
import CaseRunnerProgress from './CaseRunnerProgress';
import { PlannerJobPanel, SourceJobSection } from './SourceJobSections';
import { caseCce } from '../_lib/caseView';
import { recoveryCaseEvents } from '../_lib/caseJourney';
import type { BreakdownCase } from '../_lib/types';

interface RecoveryCaseDetailProps {
  breakdownCase: BreakdownCase;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  /** Refresh the case list after a replacement decision or assignment. */
  onCaseChanged: () => void;
  /** Edit state of the source job section (owned by the drawer to guard closing). */
  jobEdit: CaseEditApi;
}

/** Case-level fields. The status lives in the drawer header (one status per
 *  case — see caseStatus), so the raw recovery lifecycle is not repeated. */
function caseFields(c: BreakdownCase, person: (v: string) => string): CaseField[] {
  return [
    { key: 'summary', value: c.summary ?? '', wide: true },
    { key: 'customer', value: [c.customerName, c.customerPhone].filter(Boolean).join(' · ') },
    { key: 'location', value: c.location ?? '' },
    { key: 'reportedAt', label: 'Reported', value: fmtDateTime(c.reportedAt) },
    { key: 'workshopName', label: 'Workshop', value: c.workshopName ?? '' },
    { key: 'cce', label: 'CCE', value: caseCce(c) ? person(caseCce(c)) : '' },
    { key: 'recoveryTeam', label: 'Recovery team', value: c.recoveryTeam ?? '' },
    { key: 'towVendor', label: 'Tow vendor', value: c.towVendor ?? '' },
    { key: 'onsiteVendor', label: 'On-site vendor', value: c.onsiteVendor ?? '' },
    { key: 'claimType', label: 'Claim type', value: c.claimType ? statusLabel(c.claimType) : '' },
    { key: 'reportedBy', value: c.reportedByUser?.fullName ?? '' },
    { key: 'appointmentAt', label: 'Appointment', value: c.appointmentAt ? fmtDateTime(c.appointmentAt) : '' },
    { key: 'elapsed', value: timeAgo(c.minutesSinceReport) },
  ];
}

/** The latest mobile report, when the SRT filed one. */
function mobileReportFields(r: NonNullable<BreakdownCase['mobileReport']>): CaseField[] {
  return [
    { key: 'jobType', value: r.jobType },
    { key: 'caller', value: [r.callerName, r.callerPhone].filter(Boolean).join(' · ') },
    { key: 'workshop', value: r.workshop ?? '' },
    { key: 'tow', value: [r.towingVendor, r.towPhone].filter(Boolean).join(' · ') },
    { key: 'breakdownDetails', value: r.breakdownDetails, wide: true },
    { key: 'actionTaken', value: r.actionTaken ?? '', wide: true },
    { key: 'remarks', value: r.remarks ?? '', wide: true },
  ];
}

/** Mobile-app evidence with the shared lightbox, plus the desk-side upload control. */
function CaseEvidence({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  return (
    <CaseAttachments
      title="Evidence photos"
      urls={(c.mobilePhotos ?? []).map((p) => p.url)}
      label={`${c.vehicle.vehicleNumber} evidence`}
      emptyText="No photos from the mobile app yet."
    >
      <PhotoUpload breakdownCaseId={c.id} vehicleId={c.vehicleId} category="breakdown" invalidateKeys={[['breakdowns']]} />
    </CaseAttachments>
  );
}

/** Case milestones merged with the source job's journey; the runner feed sits underneath. */
function CaseJourney({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  const journey = useJobJourney(c.sourceJob?.id);
  return (
    <CaseHistory
      title="History"
      events={mergeHistory(recoveryCaseEvents(c), journey.events)}
      loading={journey.loading}
      error={journey.error}
      onRetry={journey.retry}
    >
      <CaseRunnerProgress caseId={c.id} />
    </CaseHistory>
  );
}

/** SRT form (CCE pre-fills it; the mobile form opens with it) and the replacement decision. */
function CaseControls({ breakdownCase: c, onCaseChanged }: { breakdownCase: BreakdownCase; onCaseChanged: () => void }) {
  const [showSrtForm, setShowSrtForm] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="compact" variant="outline" onClick={() => setShowSrtForm(true)} title={termDefinition('SRT')}>
        SRT form
      </Button>
      {c.sourceJob && <CaseReplacementControls job={c.sourceJob} caseId={c.id} onSaved={onCaseChanged} />}
      {showSrtForm && (
        <SrtFormModal
          breakdownCaseId={c.id}
          vehicleNumber={c.vehicle.vehicleNumber}
          vehicleModel={c.vehicle.model}
          customerName={c.customerName}
          customerPhone={c.customerPhone}
          location={c.location}
          incidentType={c.incidentType}
          onClose={() => setShowSrtForm(false)}
          // The runner-link handoff lives on the planner job panel (Send to
          // SRT) — after save-and-send just close; the case list refreshes and
          // the CCE sends from there with the prefill already stored.
          onSendRunnerLink={() => {
            setShowSrtForm(false);
            onCaseChanged();
          }}
        />
      )}
    </div>
  );
}

/**
 * Everything an open case holds beyond its table row: the case fields and
 * controls, the mobile report, the source job (read-only, Edit for permitted
 * fields), evidence photos, the merged history, and the board's full job
 * panel behind a toggle.
 */
export default function RecoveryCaseDetail({
  breakdownCase: c,
  handleSave,
  setSendTarget,
  onCaseChanged,
  jobEdit,
}: RecoveryCaseDetailProps) {
  const { name } = usePeopleDirectory();
  return (
    <CaseDetail>
      <CaseSection title="Case" fields={caseFields(c, name)} columns={3}>
        <CaseControls breakdownCase={c} onCaseChanged={onCaseChanged} />
      </CaseSection>
      {c.mobileReport && <CaseSection title="Mobile report" fields={mobileReportFields(c.mobileReport)} />}
      {c.sourceJob && <SourceJobSection job={c.sourceJob} edit={jobEdit} />}
      <CaseEvidence breakdownCase={c} />
      <CaseJourney breakdownCase={c} />
      {c.sourceJob && <PlannerJobPanel jobId={c.sourceJob.id} handleSave={handleSave} setSendTarget={setSendTarget} />}
    </CaseDetail>
  );
}
