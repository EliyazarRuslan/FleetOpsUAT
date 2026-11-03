'use client';

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  buildPeopleDirectory,
  EMPTY_PEOPLE_DIRECTORY,
  humanisePeopleInText,
  resolvePerson,
  type PersonRecord,
} from '@/lib/format/person';

interface CceUser { fullName: string | null; cce: string | null; email: string | null }
interface MobileUser { fullName: string | null; email: string | null }
interface WebUser { full_name: string | null; first_name?: string | null; last_name?: string | null; email: string | null }

const STALE = 10 * 60 * 1000;

async function getList<T>(url: string): Promise<T[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url} (${res.status})`);
  const body = (await res.json()) as { data?: T[] };
  return body.data ?? [];
}

function webUserName(u: WebUser): string | null {
  const parts = [u.first_name, u.last_name].filter(Boolean).join(' ');
  return u.full_name?.trim() || parts || null;
}

async function loadDirectory(includeWebUsers: boolean) {
  // allSettled: a list this role can't read just means fewer matches.
  const [web, cce, mobile] = await Promise.allSettled([
    includeWebUsers ? getList<WebUser>('/api/settings/users') : Promise.resolve([]),
    getList<CceUser>('/api/settings/cce-users'),
    getList<MobileUser>('/api/mobile-users'),
  ]);
  const value = <T,>(r: PromiseSettledResult<T[]>): T[] => (r.status === 'fulfilled' ? r.value : []);
  const records: PersonRecord[] = [
    ...value(web).map((u) => ({ name: webUserName(u), email: u.email })),
    ...value(cce).map((u) => ({ name: u.fullName, email: u.email, code: u.cce })),
    ...value(mobile).map((u) => ({ name: u.fullName, email: u.email })),
  ];
  return buildPeopleDirectory(records);
}

/**
 * Name lookup for people the APIs return as emails or CCE codes. Reads the
 * lists any signed-in user may see (CCE roster, mobile crew); pass
 * `includeWebUsers` only on super_admin screens (Settings), where
 * `/api/settings/users` adds every web user. One cached query backs every
 * caller, so rows can call it freely. Until it loads (or if it fails)
 * `resolvePerson` still never shows a raw email.
 */
export function usePeopleDirectory({ includeWebUsers = false }: { includeWebUsers?: boolean } = {}) {
  const { data } = useQuery({
    queryKey: ['people-directory', includeWebUsers],
    queryFn: () => loadDirectory(includeWebUsers),
    staleTime: STALE,
  });
  const directory = data ?? EMPTY_PEOPLE_DIRECTORY;
  const name = useCallback((value: string | null | undefined) => resolvePerson(value, directory), [directory]);
  const text = useCallback((value: string) => humanisePeopleInText(value, directory), [directory]);
  return { directory, name, text };
}
