'use client';

import { useCallback, useState } from 'react';
import { toggleKey } from './dataTableModel';

/** The viewer's hidden columns for one table (resets when the tab remounts). */
export function useHiddenColumns() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = useCallback((key: string) => setHidden((prev) => toggleKey(prev, key)), []);
  const reset = useCallback(() => setHidden(new Set()), []);
  return { hidden, toggle, reset };
}
