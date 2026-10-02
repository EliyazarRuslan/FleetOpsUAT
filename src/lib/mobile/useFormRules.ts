'use client';

import { useQuery } from '@tanstack/react-query';
import { mobileApi } from '@/lib/mobile/client';
import { DEFAULT_FORM_RULES, type FormRules } from '@/lib/formRules/catalog';

export const FORM_RULES_QUERY_KEY = ['mobile-form-rules'] as const;

/**
 * Effective required-field rules for the mobile forms (Settings → Required
 * Fields). Persisted offline on its own query key; before the first fetch,
 * and whenever the server is unreachable, the catalog defaults apply so a
 * form is never left without rules.
 */
export function useFormRules(): FormRules {
  const { data } = useQuery<FormRules>({
    queryKey: FORM_RULES_QUERY_KEY,
    queryFn: () => mobileApi.get<FormRules>('/api/mobile/form-rules'),
    staleTime: 5 * 60_000,
  });
  return data ?? DEFAULT_FORM_RULES;
}
