/**
 * Shared response shapes for fixed-format workbook loaders (Data Load page).
 * Both the Replacement Pool and Vehicle Availability importers return these so
 * one UI component (FixedUploadSection) can drive either flow.
 */

export interface FixedUploadPreviewTab {
  name: string;
  rows: number;
  skipped: number;
  detail?: string;
}

export interface FixedUploadPreview {
  tabs: FixedUploadPreviewTab[];
  totalRows: number;
  newCount?: number;
  updateCount?: number;
  sample: { headers: string[]; rows: string[][] };
}

export interface FixedUploadCommitCount {
  label: string;
  value: number;
  tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral';
}

export interface FixedUploadCommitResult {
  results: FixedUploadCommitCount[];
  errors: string[];
}
