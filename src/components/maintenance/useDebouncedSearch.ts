"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Controlled search text plus a debounced, trimmed copy for query keys. The
 * timer runs from the change handler, so no effect ever sets state.
 */
export function useDebouncedSearch(delay = 300) {
  const [input, setInput] = useState("");
  const [value, setValue] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onChange = useCallback(
    (next: string) => {
      setInput(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setValue(next.trim()), delay);
    },
    [delay],
  );
  return { input, value, onChange };
}
