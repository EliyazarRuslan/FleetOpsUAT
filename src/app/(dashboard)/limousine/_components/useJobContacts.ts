'use client';

import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import { isLimousineJobContact, type LimousineJobContact, type LimousineJobContactType } from '@/lib/limousineJobContacts';
import { jsonInit } from '../_lib/limoFetch';
import { CONTACT_TYPE_LABEL } from '../_lib/newJobAccountDraft';

export interface JobContactSearchResponse {
  success: boolean;
  data: LimousineJobContact[];
  exactMatch?: boolean;
}

interface RawContactResponse { success?: unknown; error?: unknown; data?: unknown; exactMatch?: unknown }

const contactsUrl = (accountId: string) => `/api/limousine/accounts/${encodeURIComponent(accountId)}/contacts`;
const errorText = (result: RawContactResponse, fallback: string) => (typeof result.error === 'string' ? result.error : fallback);

/** Status-checked read of a contacts call; a non-2xx keeps the server's message. */
async function readContactResponse(response: Response, fallback: string): Promise<RawContactResponse> {
  if (!response.ok) {
    const failure: RawContactResponse = await response.json().catch(() => ({}));
    throw new Error(errorText(failure, fallback));
  }
  return response.json().catch(() => ({}));
}

/** The account's saved contacts of one type matching the typed name (all of them before typing). */
export function useJobContactSearch(accountId: string | null, type: LimousineJobContactType, active: boolean, text: string) {
  const term = useDebounced(active ? text.trim() : '');
  const query = useQuery<JobContactSearchResponse>({
    queryKey: ['limousine-job-contacts', accountId ?? undefined, type, term],
    queryFn: async () => {
      if (!accountId) throw new Error('Select an account to search its contacts');
      const fallback = `Unable to search ${CONTACT_TYPE_LABEL[type]} contacts`;
      const response = await fetch(`${contactsUrl(accountId)}?type=${type}&q=${encodeURIComponent(term)}`);
      const result = await readContactResponse(response, fallback);
      if (result.success !== true || !Array.isArray(result.data)) throw new Error(errorText(result, fallback));
      const contacts = result.data.filter(isLimousineJobContact);
      if (contacts.length !== result.data.length) throw new Error('Invalid saved contact response');
      return { success: true, data: contacts, exactMatch: result.exactMatch === true };
    },
    enabled: Boolean(accountId && active && (!term || term.length >= 2)),
    staleTime: 30_000,
    retry: false,
  });
  return { query, term, matches: query.data?.data ?? [] };
}

export type JobContactSearch = ReturnType<typeof useJobContactSearch>;

/** Save a new contact (POST) or update a saved one (PUT `contactId`); resolves to the stored contact. */
export async function writeJobContact(
  accountId: string,
  type: LimousineJobContactType,
  body: { fullName: string; phone: string; email: string },
  contactId?: string,
): Promise<LimousineJobContact> {
  const fallback = contactId ? 'Unable to update contact' : 'Unable to save contact';
  const response = contactId
    ? await fetch(`${contactsUrl(accountId)}/${encodeURIComponent(contactId)}`, jsonInit('PUT', body))
    : await fetch(contactsUrl(accountId), jsonInit('POST', { contactType: type, ...body }));
  const result = await readContactResponse(response, fallback);
  if (result.success !== true || !isLimousineJobContact(result.data) || result.data.contactType !== type) {
    throw new Error(errorText(result, fallback));
  }
  return result.data;
}
