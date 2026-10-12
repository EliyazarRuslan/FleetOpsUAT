'use client';

import { useState, type ReactNode } from 'react';
import { LookupDraftContext, createLookupDraftStore } from './lookupDrafts';

/**
 * Collects unmatched lookup text for one form so its `SubmitHint` can say
 * "Pick a plate from the list". `Modal` already wraps every dialog in one.
 */
export default function LookupDraftScope({ children }: { children: ReactNode }) {
  const [store] = useState(createLookupDraftStore);
  return <LookupDraftContext.Provider value={store}>{children}</LookupDraftContext.Provider>;
}
