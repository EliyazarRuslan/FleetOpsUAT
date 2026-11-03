'use client';

import { useCaseEdit, type CaseEditApi } from '@/components/ui/case/useCaseEdit';
import type { CaseFieldKey } from '@/lib/accidents/casePatch';
import type { IncidentCaseDto } from '@/lib/accidents/web/types';
import { incidentApi } from '../../../_lib/incidentApi';
import { fieldValues } from './caseModel';

/** Edit state for one drawer section: sends only the changed keys, then refreshes the case. */
export function useIncidentEdit(kase: IncidentCaseDto, keys: readonly CaseFieldKey[], refresh: () => Promise<void>): CaseEditApi {
  return useCaseEdit({
    values: fieldValues(kase, keys),
    scope: kase.id,
    onSave: async (changes) => {
      await incidentApi.patch(kase.id, changes);
      await refresh();
    },
  });
}
