// Vehicle checks — client mirror of /api/vehicle-checks (server shapes live in
// src/server/vehicleCondition/staff{List,Detail}.ts). Keep in sync.
import type { ConditionRole, DamageType, DiagramType, DiagramView, MarkStatus, Severity } from '@/lib/vehicleCondition/types';

export type { ConditionRole };

export interface VehicleCheckRow {
  conditionId: string;
  voucherId: number;
  voucherType: string;
  sectionKey: string;
  role: ConditionRole;
  plate: string;
  agreementNo: string | null;
  capturedAt: string | null;
  inspector: string | null;
  locked: boolean;
  newMarks: { minor: number; major: number };
  preExisting: number;
  resolved: number;
  fuelShortfallEighths: number | null;
  kmDriven: number | null;
  sentAt: string | null;
}

export interface VehicleChecksPage {
  rows: VehicleCheckRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CheckMark {
  id: string;
  view: DiagramView;
  x: number;
  y: number;
  zone: string | null;
  damageType: DamageType;
  severity: Severity;
  note: string;
  status: MarkStatus;
}

export interface CheckPhoto {
  id: string;
  markId: string | null;
  kind: string;
  angle: string | null;
  url: string;
  originalHref: string | null;
  takenAt: string | null;
}

export interface CheckReadings {
  odometerKm: number | null;
  energy: 'FUEL' | 'EV' | null;
  fuelEighths: number | null;
  batteryPct: number | null;
}

export interface CheckSignature {
  slotKey: string;
  name: string;
  signedAt: string | null;
}

export interface VehicleCheckDetail {
  condition: CheckReadings & {
    id: string;
    voucherId: number;
    sectionKey: string;
    role: ConditionRole;
    vehicleNumber: string;
    agreementNo: string | null;
    diagramType: DiagramType;
    cleanliness: string | null;
    remarks: string;
    gps: { status: 'OK' | 'DENIED' | 'UNAVAILABLE'; lat: number | null; lng: number | null; accuracyM: number | null };
    inspectorName: string | null;
    capturedAt: string | null;
    lockedAt: string | null;
  };
  marks: CheckMark[];
  photos: CheckPhoto[];
  readings: CheckReadings;
  baseline: (CheckReadings & { id: string; role: ConditionRole; lockedAt: string | null }) | null;
  compare: {
    newMarks: { minor: number; major: number };
    preExisting: number;
    resolved: number;
    kmDriven: number | null;
    odometerWentBackwards: boolean;
    fuelShortfallEighths: number | null;
    evDropPct: number | null;
  };
  voucher: {
    id: number;
    voucherNo: string;
    voucherType: string;
    status: string;
    signatures: CheckSignature[];
    pdfUrl: string | null;
    sentAt: string | null;
    sentTo: string | null;
  } | null;
}
