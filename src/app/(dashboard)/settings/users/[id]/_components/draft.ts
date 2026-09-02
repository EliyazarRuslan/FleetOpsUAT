import type { UserRow } from '../../../_lib/types';
import { userRoles } from '../../../_components/userDisplay.helpers';

/** Editable projection of a user row — what the detail form actually binds to. */
export interface Draft {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  status: 'active' | 'inactive';
  roles: string[];
}

export function draftOf(u: UserRow): Draft {
  return {
    firstName: u.first_name ?? '',
    lastName: u.last_name ?? '',
    email: u.email,
    phone: u.phone ?? '',
    status: u.status === 'active' ? 'active' : 'inactive',
    roles: userRoles(u),
  };
}

/** Setter shape shared by the form cards: patch one draft field. */
export type SetDraftField = <K extends keyof Draft>(key: K, value: Draft[K]) => void;
