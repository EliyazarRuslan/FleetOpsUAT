'use client';

import { useCaseEdit, type CaseEditApi } from '@/components/ui/case/useCaseEdit';
import type { CaseValues } from '@/components/ui/case/caseEdit';
import { accidentEditValues } from './accidentCaseFields';
import type { AccidentFieldGroup } from './accidentFields';
import type { AccidentRow } from './types';

/** Save the changed fields of one case in a single PATCH; throw to keep the draft open. */
export type AccidentPatch = (id: string, changes: CaseValues) => Promise<void>;

export type AccidentEdits = Record<AccidentFieldGroup, CaseEditApi> & {
  dirty: boolean;
  cancelAll: () => void;
};

/** One read-only-by-default edit state per drawer section (each with its own Save / Cancel). */
export function useAccidentEdits(row: AccidentRow, onPatch: AccidentPatch): AccidentEdits {
  const onSave = (changes: CaseValues) => onPatch(row.id, changes);
  const scope = row.id;
  const caseEdit = useCaseEdit({ scope, values: accidentEditValues(row, 'case'), onSave });
  const workshop = useCaseEdit({ scope, values: accidentEditValues(row, 'workshop'), onSave });
  const billing = useCaseEdit({ scope, values: accidentEditValues(row, 'billing'), onSave });
  const all = [caseEdit, workshop, billing];
  return {
    case: caseEdit,
    workshop,
    billing,
    dirty: all.some((e) => e.dirty),
    cancelAll: () => all.forEach((e) => e.cancel()),
  };
}
