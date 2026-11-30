import type { ComponentProps, ReactNode } from 'react';
import SectionJumpList from '@/components/mobile/kit/SectionJumpList';
import type { FormRules } from '@/lib/formRules/catalog';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { SECTION_ORDER, SECTION_TITLE, sectionDomId, type DetailingSectionId, type SectionView } from '../_lib/sectionStatus';
import type { ClaimEligibilityState } from '../_lib/claimEligibility';
import type { VehicleOutcomeState } from '../_lib/vehicleOutcome';
import type { useExpenseRows } from '../_lib/useExpenseRows';
import type { useJobTypeRows } from '../_lib/useJobTypeRows';
import ClaimAllowanceSection from './ClaimAllowanceSection';
import CustomerSection from './CustomerSection';
import DetailingVisitHeader from './DetailingVisitHeader';
import FormNotices from './FormNotices';
import JobSection from './JobSection';
import NotesSection from './NotesSection';
import PhotosSection from './PhotosSection';
import ScheduleSection from './ScheduleSection';
import VehicleExpensesSection from './VehicleExpensesSection';
import VehicleOutcomeSection from './VehicleOutcomeSection';
import VehicleSection from './VehicleSection';
import type { FieldErrors, FormState, SetField } from './types';

interface FormStateSlice {
  form: FormState;
  set: SetField;
  fieldErrors: FieldErrors;
  fieldsLocked: boolean;
  photosLocked: boolean;
  replacementDecision: string | null;
  workshopPairs: MobileWorkshopPair[];
  openCloseVisit: boolean;
  isRecoveryVisit: boolean;
  reviewMode: boolean;
}

type PhotosProps = Omit<ComponentProps<typeof PhotosSection>, 'locked' | 'hasReplacement' | 'view'>;

interface DetailingFormBodyProps {
  notices: ComponentProps<typeof FormNotices>;
  /** Early Job Depart verdict once the visit is started (null before Start). */
  departResult?: ReactNode;
  header: ComponentProps<typeof DetailingVisitHeader>;
  sections: Record<DetailingSectionId, SectionView>;
  amendPrompt: ReactNode;
  state: FormStateSlice;
  jobTypes: ReturnType<typeof useJobTypeRows>;
  vehicle: { mileage: ComponentProps<typeof VehicleSection>['mileage']; condition?: ReactNode; conditionPeek?: string | null };
  claim: { eligibility: ClaimEligibilityState };
  expenses: ReturnType<typeof useExpenseRows>;
  busy: { submitting: boolean; saving: boolean };
  outcome: { state: VehicleOutcomeState; workshops: string[]; vendors: string[] };
  rules: FormRules | undefined;
  photos: PhotosProps;
}

/**
 * The detailing / Recovery Form body, in reading order: visit identity,
 * notices, section jump list, then the collapsible sections (their closed
 * headers carry the known-fact summaries — no separate fact cards).
 * Presentation only — every value and handler comes from the page.
 */
export default function DetailingFormBody(p: DetailingFormBodyProps) {
  const { form, set, fieldErrors, fieldsLocked } = p.state;
  const hideReplacement = p.state.replacementDecision === 'NONE';
  const jumpTargets = SECTION_ORDER.filter((id) => id !== 'outcome' || p.outcome.state.show).map((id) => ({
    id: sectionDomId(id),
    title: SECTION_TITLE[id],
    status: p.sections[id].status,
  }));
  return (
    <div className="mobile-form-v2 mx-auto flex max-w-lg md:max-w-none flex-col gap-2.5 px-4 pt-3 pb-4">
      <DetailingVisitHeader {...p.header} />
      <FormNotices {...p.notices} />
      {p.departResult}
      <SectionJumpList sections={jumpTargets} />
      <JobSection
        form={form}
        set={set}
        locked={fieldsLocked}
        fieldErrors={fieldErrors}
        workshopPairs={p.state.workshopPairs}
        onJobTypeChangeAt={p.jobTypes.setJobTypeAt}
        onAddJobTypeRow={p.jobTypes.addJobTypeRow}
        onRemoveJobTypeRow={p.jobTypes.removeJobTypeRow}
        jobTypeOptionsFor={p.jobTypes.jobTypeOptionsFor}
        canAddJobType={p.jobTypes.canAddJobType}
        view={p.sections.job}
      />
      <VehicleSection
        form={form}
        set={set}
        fieldErrors={fieldErrors}
        locked={fieldsLocked}
        hideReplacement={hideReplacement}
        rentalLabels={p.state.openCloseVisit}
        mileage={p.vehicle.mileage}
        view={p.sections.vehicle}
        condition={p.vehicle.condition}
        conditionPeek={p.vehicle.conditionPeek}
      />
      <CustomerSection form={form} set={set} locked={fieldsLocked} view={p.sections.customer} />
      <ScheduleSection form={form} set={set} locked={fieldsLocked} view={p.sections.schedule} />
      <ClaimAllowanceSection
        form={form}
        set={set}
        locked={fieldsLocked}
        showSrtTier={p.state.isRecoveryVisit}
        overtimeError={fieldErrors.overtimeStart}
        eligibility={p.claim.eligibility}
        view={p.sections.claim}
      />
      {p.amendPrompt}
      <VehicleExpensesSection
        rows={form.expenses}
        pickedPhotos={p.expenses.expensePhotos}
        onRowChange={p.expenses.setExpenseRow}
        onRowPhotosChange={p.expenses.setExpenseRowPhotos}
        onAddRow={p.expenses.addExpenseRow}
        onRemoveRow={p.expenses.removeExpenseRow}
        locked={fieldsLocked}
        busy={p.busy.submitting || p.busy.saving}
        errors={p.expenses.expenseErrors}
        userVehicle={form.vehicleNumber}
        replacementVehicle={form.replacementVehicle}
        hideReplacement={hideReplacement}
        view={p.sections.expenses}
      />
      <VehicleOutcomeSection
        show={p.outcome.state.show}
        value={p.outcome.state.value}
        onChange={(next) => set('vehicleOutcome', next)}
        locked={fieldsLocked}
        error={fieldErrors.vehicleOutcome}
        askWorkshop={p.outcome.state.askWorkshop}
        workshopName={p.outcome.state.workshopName}
        onWorkshopChange={(next) => set('workshopName', next)}
        workshopError={fieldErrors.workshopName}
        workshops={p.outcome.workshops}
        askVendor={p.outcome.state.askVendor}
        towVendor={form.towVendor}
        onVendorChange={(next) => set('towVendor', next)}
        vendorError={fieldErrors.towVendor}
        vendors={p.outcome.vendors}
        askOutsourceType={p.outcome.state.askOutsourceType}
        outsourceType={form.outsourceType}
        onOutsourceTypeChange={(next) => set('outsourceType', next)}
        outsourceTypeError={fieldErrors.outsourceType}
        view={p.sections.outcome}
      />
      <NotesSection form={form} set={set} locked={fieldsLocked} rules={p.rules} fieldErrors={fieldErrors} view={p.sections.notes} showActionTaken={p.state.isRecoveryVisit} />
      <PhotosSection
        {...p.photos}
        locked={p.state.photosLocked}
        hasReplacement={Boolean(form.replacementVehicle)}
        view={p.sections.photos}
      />
    </div>
  );
}
