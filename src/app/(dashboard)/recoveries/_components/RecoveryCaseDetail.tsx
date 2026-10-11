'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import PhotoUpload from '@/components/ui/PhotoUpload';
import { MediaThumb } from '@/components/ui/MediaThumb';
import SrtFormModal from '@/components/recoveries/SrtFormModal';
import JobDetailPanel from '@/app/(dashboard)/command-center/_components/JobDetailPanel';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import { timeAgo } from '@/lib/breakdownTone';
import { fmtDateTime } from '@/lib/format/date';
import CaseReplacementControls from './CaseReplacementControls';
import CaseRunnerProgress from './CaseRunnerProgress';
import { caseCce, CCE_FACT, WIDE_FACT, XL_FACT } from '../_lib/caseView';
import type { BreakdownCase } from '../_lib/types';

interface RecoveryCaseDetailProps {
  breakdownCase: BreakdownCase;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  /** Refresh the case list after a replacement decision or assignment. */
  onCaseChanged: () => void;
}

interface FactItem {
  label: string;
  value: string;
  /** Responsive visibility: a column's value shows here only where that column is hidden. */
  className?: string;
}

/** One labelled fact in the case strip; blank values are dropped by the caller. */
function Fact({ label, value, className }: FactItem) {
  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className ?? ''}`}>
      <span className="label-th">{label}</span>
      <span className="text-xs text-neutral-700">{value}</span>
    </span>
  );
}

/** Case-level fields the table row has no column for at the current width. */
function CaseFacts({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  const facts: FactItem[] = [
    { label: 'Summary', value: c.summary ?? '', className: XL_FACT },
    { label: 'Location', value: c.location ?? '', className: XL_FACT },
    { label: 'Workshop', value: c.workshopName ?? '', className: WIDE_FACT },
    { label: 'CCE', value: caseCce(c), className: CCE_FACT },
    { label: 'Recovery', value: c.recoveryStatus ?? '' },
    { label: 'Team', value: c.recoveryTeam ?? '' },
    { label: 'Tow', value: c.towVendor ?? '' },
    { label: 'Onsite', value: c.onsiteVendor ?? '' },
    { label: 'Claim', value: c.claimType ?? '' },
    { label: 'Reported by', value: c.reportedByUser?.fullName ?? '' },
    { label: 'Appointment', value: c.appointmentAt ? fmtDateTime(c.appointmentAt) : '' },
    { label: 'Elapsed', value: timeAgo(c.minutesSinceReport) },
  ].filter((f) => f.value.trim() !== '');

  return (
    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
      {facts.map((f) => <Fact key={f.label} {...f} />)}
    </div>
  );
}

/** Mobile-app evidence plus the desk-side upload control. */
function CaseEvidence({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  const photos = c.mobilePhotos ?? [];
  return (
    <div className="rounded-lg border border-neutral-200 px-4 py-3">
      <p className="label-th mb-2">Evidence photos</p>
      {photos.length > 0 && (
        <div className="mb-2">
          <p className="mb-1 text-xs text-neutral-400">From mobile app — tap to enlarge</p>
          <div className="flex flex-wrap gap-2">
            {photos.map((p) => (
              <a
                key={p.id}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block size-20 overflow-hidden rounded-lg border border-neutral-200 hover:ring-2 hover:ring-primary"
              >
                <MediaThumb url={p.url} alt="Mobile evidence" />
              </a>
            ))}
          </div>
        </div>
      )}
      <PhotoUpload
        breakdownCaseId={c.id}
        vehicleId={c.vehicleId}
        category="breakdown"
        invalidateKeys={[['breakdowns']]}
      />
    </div>
  );
}

/**
 * Everything an open case holds beyond its table row: the case-only fields,
 * the replacement decision, the mobile report, the source job's full board
 * detail panel, the case runner feed and evidence photos.
 */
export default function RecoveryCaseDetail({
  breakdownCase: c,
  handleSave,
  setSendTarget,
  onCaseChanged,
}: RecoveryCaseDetailProps) {
  const [showSrtForm, setShowSrtForm] = useState(false);

  return (
    <div className="space-y-3 border-t border-b-2 border-neutral-200 bg-[var(--color-cream)]/40 px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <CaseFacts breakdownCase={c} />
        <span className="flex items-center gap-2">
          {/* CCE pre-fills the SRT form here; the mobile form opens with it. */}
          <Button size="compact" variant="outline" onClick={() => setShowSrtForm(true)}>
            SRT form
          </Button>
          {c.sourceJob && (
            <CaseReplacementControls job={c.sourceJob} caseId={c.id} onSaved={onCaseChanged} />
          )}
        </span>
      </div>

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
          // The runner-link handoff lives on the job panel below (Send to SRT)
          // — after save-and-send just close; the case list refreshes and the
          // CCE sends from there with the prefill already stored.
          onSendRunnerLink={() => {
            setShowSrtForm(false);
            onCaseChanged();
          }}
        />
      )}

      {c.mobileReport && (
        <div className="rounded-lg border border-amber-100 bg-amber-50/40 px-3 py-2">
          <p className="label-th mb-1 text-amber-700">Mobile report</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
            <span className="font-medium text-charcoal">{c.mobileReport.jobType}</span>
            {c.mobileReport.callerName && (
              <span>Caller: {c.mobileReport.callerName}{c.mobileReport.callerPhone ? ` · ${c.mobileReport.callerPhone}` : ''}</span>
            )}
            {c.mobileReport.workshop && <span>Workshop: {c.mobileReport.workshop}</span>}
            {c.mobileReport.towingVendor && (
              <span>Tow: {c.mobileReport.towingVendor}{c.mobileReport.towPhone ? ` (${c.mobileReport.towPhone})` : ''}</span>
            )}
          </div>
          {c.mobileReport.breakdownDetails && (
            <p className="mt-1 text-xs text-neutral-600">{c.mobileReport.breakdownDetails}</p>
          )}
          {c.mobileReport.actionTaken && (
            <p className="mt-1 text-xs text-charcoal"><span className="font-semibold">Action taken:</span> {c.mobileReport.actionTaken}</p>
          )}
          {c.mobileReport.remarks && (
            <p className="mt-0.5 text-xs text-neutral-500">Remarks: {c.mobileReport.remarks}</p>
          )}
        </div>
      )}

      {/* Replicated-from-planner case — the board's own job detail panel, so
          the job reads and edits identically here and on the planner. */}
      {c.sourceJob && (
        <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
          <JobDetailPanel jobId={c.sourceJob.id} handleSave={handleSave} setSendTarget={setSendTarget} />
        </div>
      )}

      <CaseRunnerProgress caseId={c.id} />
      <CaseEvidence breakdownCase={c} />
    </div>
  );
}
