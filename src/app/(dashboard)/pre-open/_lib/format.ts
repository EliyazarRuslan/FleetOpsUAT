// Display helpers for pre-open checks — pure, so the queue, drawer and QC
// panel agree. Tones are StatusBadge semantic tones (dark-mode safe).
import type { StatusTone } from '@/components/ui/StatusBadge';
import type { ActionCategory, ActionSource, ActionStatus, CheckStatus } from '@/lib/preopen/types';
import type { PreopenCheckDetail } from './api';

/** Drawer heading id (aria-labelledby). */
export const PREOPEN_TITLE_ID = 'preopen-check-title';

export const STATUS_LABEL: Readonly<Record<CheckStatus, string>> = {
  SUBMITTED: 'Submitted',
  IN_PREP: 'In prep',
  READY_FOR_QC: 'Ready for QC',
  QC_PASSED: 'Ready for delivery',
  QC_FAILED: 'QC failed',
  LAPSED: 'Lapsed',
  CONSUMED: 'Handed over',
};

export const STATUS_TONE: Readonly<Record<CheckStatus, StatusTone>> = {
  SUBMITTED: 'neutral',
  IN_PREP: 'warning',
  READY_FOR_QC: 'info',
  QC_PASSED: 'success',
  QC_FAILED: 'danger',
  LAPSED: 'neutral',
  CONSUMED: 'neutral',
};

export const ACTION_STATUS_LABEL: Readonly<Record<ActionStatus, string>> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  WAIVED: 'Waived',
};

export const ACTION_STATUS_TONE: Readonly<Record<ActionStatus, StatusTone>> = {
  OPEN: 'warning',
  IN_PROGRESS: 'info',
  DONE: 'success',
  WAIVED: 'neutral',
};

export const SOURCE_LABEL: Readonly<Record<ActionSource, string>> = {
  DERIVED: 'Derived',
  MANUAL: 'Manual',
  QC: 'QC send-back',
};

export const CATEGORY_LABEL: Readonly<Record<ActionCategory, string>> = {
  BODYWORK: 'Bodywork',
  INTERIOR: 'Interior',
  TYRES: 'Tyres',
  KIT: 'Kit',
  ELECTRICAL: 'Electrical',
  OBSERVATION: 'Observation',
  OTHER: 'Other',
};

/** Pure: may a QC Lead sign the check off now, and why not (the server's own rule, Task 3.2). */
export function signStateOf(view: Pick<PreopenCheckDetail, 'status' | 'qcSignState'>): { signable: boolean; title: string | undefined } {
  if (view.status !== 'READY_FOR_QC') return { signable: false, title: 'Not ready for QC' };
  const s = view.qcSignState;
  return s.ok ? { signable: true, title: undefined } : { signable: false, title: s.reason };
}
