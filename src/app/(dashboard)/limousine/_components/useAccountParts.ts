'use client';

import { useRef, useState } from 'react';
import type { NewJobAccount } from '../_lib/newJob';
import { accountPartsOf, newJobAccountOf, type AccountParts, type NewJobAccountInitial } from '../_lib/newJobAccountDraft';

type PartsPatch = Partial<AccountParts> | ((current: AccountParts) => Partial<AccountParts>);

/**
 * The Account / Assignment panel's data. Every change is handed to `onChange`
 * from the event that makes it (Create job and the cost estimate read it), not
 * from an effect. `latest` keeps several changes in one event (or after an await)
 * from overwriting each other.
 */
export function useAccountParts(initial: NewJobAccountInitial | undefined, onChange: ((draft: NewJobAccount) => void) | undefined) {
  const [parts, setParts] = useState<AccountParts>(() => accountPartsOf(initial));
  const latest = useRef(parts);

  function update(patch: PartsPatch) {
    const next = { ...latest.current, ...(typeof patch === 'function' ? patch(latest.current) : patch) };
    latest.current = next;
    setParts(next);
    onChange?.(newJobAccountOf(next));
  }

  return { parts, update };
}

export type AccountPartsUpdate = ReturnType<typeof useAccountParts>['update'];
