import type { ReactNode } from 'react';
import ContactLinks from '@/components/mobile/ContactLinks';
import FormSection from '@/components/mobile/kit/FormSection';
import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import VisitHeader from '@/components/mobile/kit/VisitHeader';
import Spinner from '@/components/ui/spinner';
import { ACTION_EFFECT } from '@/lib/mobile/statusLanguage';
import { breakdownIdentity } from '../_lib/breakdownIdentity';
import type { BreakdownCard } from '@/lib/mobile/types';
import type { BreakdownFormState } from '@/components/mobile/breakdown/types';
import {
  BREAKDOWN_SECTION_TITLE,
  breakdownSectionDomId,
  type BreakdownSectionId,
  type BreakdownSectionView,
} from '../_lib/breakdownSections';

/** Top-of-form notices: first-load spinner and the read-only (completed) banner. */
export function FormTopNotices({ showSpinner, locked }: { showSpinner: boolean; locked: boolean }) {
  return (
    <>
      {showSpinner ? (
        <div className="flex items-center justify-center py-10">
          <Spinner size="lg" />
        </div>
      ) : null}

      {locked && (
        <p role="status" className="chip-success rounded-md px-3 py-2.5 text-mobile-support font-medium">
          This job is completed — the form is read-only. Ask the CCE to reopen it if
          anything needs to change.
        </p>
      )}
    </>
  );
}

interface BreakdownHeaderProps {
  state: BreakdownFormState;
  card: BreakdownCard | null;
  checkedIn: boolean;
  locked: boolean;
}

/** Plate-led identity for the breakdown report: the immediate task, where,
 *  the caller to ring, and check in → fill report → submitted. */
export function BreakdownHeader({ state, card, checkedIn, locked }: BreakdownHeaderProps) {
  const id = breakdownIdentity(state, card, { checkedIn, locked });
  return (
    <VisitHeader
      plate={id.plate}
      model={id.model}
      jobType={id.jobType}
      task={id.task}
      location={id.location}
      signal={id.signal}
      workflow={id.workflow}
      refs={id.refs}
    >
      {id.phone && <ContactLinks value={id.phone} />}
    </VisitHeader>
  );
}

/** One breakdown report section — the kit FormSection with this form's ids/titles. */
export function BreakdownSection({ id, view, children }: { id: BreakdownSectionId; view: BreakdownSectionView; children: ReactNode }) {
  return (
    <FormSection
      id={breakdownSectionDomId(id)}
      title={BREAKDOWN_SECTION_TITLE[id]}
      status={view.status}
      summary={view.summary}
      statusText={view.statusText}
      defaultOpen={view.defaultOpen}
    >
      {children}
    </FormSection>
  );
}

interface BreakdownActionBarProps {
  locked: boolean;
  submitting: boolean;
  submitError: string | null;
  /** Blank required fields — shown, not blocking (Submit validates). */
  requiredHint: string | null;
  onSubmit: () => void;
}

function BarStatus({ locked, submitError, requiredHint }: Omit<BreakdownActionBarProps, 'submitting' | 'onSubmit'>) {
  if (locked) {
    return (
      <output className="chip-success flex min-h-12 w-full items-center justify-center rounded-md px-3 font-medium">
        Report submitted
      </output>
    );
  }
  return (
    <>
      {submitError && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 font-medium text-red-700">
          {submitError}
        </p>
      )}
      {requiredHint && <p className="font-medium text-[var(--color-warning)]">{requiredHint}</p>}
    </>
  );
}

/** Sticky action: Submit Report while open; "Report submitted" once the job is locked. */
export function BreakdownActionBar(props: BreakdownActionBarProps) {
  const { locked, submitting, onSubmit } = props;
  return (
    <StickyActionBar
      status={<BarStatus locked={locked} submitError={props.submitError} requiredHint={props.requiredHint} />}
      primary={
        locked
          ? null
          : { label: 'Submit Report', onClick: onSubmit, loading: submitting, effect: ACTION_EFFECT['breakdown-report'] }
      }
    />
  );
}
