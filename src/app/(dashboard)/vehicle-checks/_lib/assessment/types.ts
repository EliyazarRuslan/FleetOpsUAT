// Damage assessments — client mirror of /api/damage-assessments (server shapes
// live in src/server/damageBilling/{assessmentList,assessments,inputs}.ts).
// Keep in sync. Line / option shapes come from the client-safe adjustments module.
import type {
  AdjustedLine, AssessmentOptions, AssessmentTotals, LineEdit, ManualLine, RemovedAdjustedLine, RemovedLine,
} from '@/lib/damageBilling/adjustments';
import type { AssessmentListFilter } from '@/lib/damageBilling/assessmentSchemas';
import type { Outcome, VehicleStatusChoice } from '@/lib/damageBilling/settlement';
import type { AssessmentStatus, PriceTable } from '@/lib/damageBilling/types';
import type { DamageType, DiagramType, DiagramView, Severity } from '@/lib/vehicleCondition/types';

export type { AdjustedLine, AssessmentListFilter, AssessmentStatus, LineEdit, ManualLine, Outcome, PriceTable, RemovedAdjustedLine, RemovedLine, VehicleStatusChoice };

export interface AssessListRow {
  conditionId: string;
  voucherId: number;
  plate: string;
  agreementNo: string | null;
  capturedAt: string | null;
  lockedAt: string | null;
  newMarks: number;
  fuelShortfallEighths: number | null;
  /** Battery % below the EV return target (what damage billing charges for). */
  evShortfallPct: number | null;
  dirty: boolean;
  missingItems: boolean;
  warningLights: boolean;
  assessment: {
    id: string;
    ref: string;
    status: AssessmentStatus;
    total: number;
    needsManager: boolean;
    customerName: string | null;
    createdAt: string | null;
  } | null;
}

export interface AssessListPage {
  rows: AssessListRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { toAssess: number; needsManager: number; open: number };
}

export interface AssessmentMark {
  id: string;
  view: DiagramView;
  zoneLabel: string;
  damageType: DamageType;
  severity: Severity;
  note: string;
  x: number;
  y: number;
}

export interface EvidencePhoto {
  id: string;
  markId: string | null;
  kind: string;
  angle: string | null;
  url: string;
  takenAt: string | null;
}

export interface ReadingSet {
  odometerKm: number | null;
  energy: 'FUEL' | 'EV' | null;
  fuelEighths: number | null;
  batteryPct: number | null;
}

export interface AssessmentView {
  id: string;
  ref: string;
  conditionId: string;
  vehicleNumber: string;
  agreementNo: string | null;
  customerName: string | null;
  priceTable: PriceTable;
  mileageAllowanceKm: number | null;
  status: AssessmentStatus;
  subtotal: number;
  gstRate: number;
  gstAmount: number;
  total: number;
  needsManager: boolean;
  rowVersion: string;
  options: Omit<AssessmentOptions, 'approvedRaises'>;
  recomputed: {
    lines: AdjustedLine[];
    removed: RemovedAdjustedLine[];
    coarseMarkIds: string[];
    totals: AssessmentTotals;
    outOfDate: boolean;
  };
  editable: boolean;
  canSign: boolean;
  /** M4 settle — see src/server/damageBilling/assessments.ts AssessmentView. */
  customerCode: string | null;
  signedBy: number | null;
  signedByName: string | null;
  signedAt: string | null;
  pdfReady: boolean;
  sentTo: string[];
  sentAt: string | null;
  chargeId: string | null;
  charge: { id: string; ref: string; status: string } | null;
  outcomeNote: string | null;
  suggestedStatus: VehicleStatusChoice;
  confirmedStatus: string | null;
  workshopJobId: string | null;
  defaultRecipients: string[];
  /** M5: no customer on the agreement — the CCE sets one before sending. */
  customerMissing: boolean;
  /** M5 (D2): pricing a "price needed" line above this needs a manager. */
  priceNeededManagerThreshold: number;
  /** M5: a send is in progress (the assessment is frozen until it is recorded). */
  sendClaimActive?: boolean;
  inputs: {
    diagramType: DiagramType;
    marks: AssessmentMark[];
    readings: { out: ReadingSet | null; in: ReadingSet };
    compareDetail: { kmDriven: number | null; fuelShortfallEighths: number | null; evDropPct: number | null };
    checklist: { cleanliness: 'CLEAN' | 'ACCEPTABLE' | 'DIRTY' | null; missingItems: string[]; warningLights: boolean };
    vehicle: { priceTable: PriceTable; vanOrLorry: boolean; model: string | null };
    photos: EvidencePhoto[];
    capturedAt: string | null;
    lockedAt: string | null;
    checkOutAt: string | null;
  };
}

/** Damage billing actions the user holds on vehicle-checks (canDo). */
export interface AssessmentCan { assess: boolean; approve: boolean; send: boolean; outcome: boolean }
