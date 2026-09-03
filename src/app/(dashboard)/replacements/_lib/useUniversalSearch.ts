import { useCallback, useEffect, useRef, useState } from 'react';
import type { useRouter } from 'next/navigation';
import { buildReplacementsUrl } from './replacementsUrl';

type Router = ReturnType<typeof useRouter>;

const URL_SYNC_DELAY_MS = 350;

/**
 * Universal search value for the combined page, mirrored to `?q=` from the
 * change handler (debounced) rather than an effect, so the address bar and a
 * shared link keep the plate the user was looking for.
 */
export function useUniversalSearch(args: { router: Router; tab: string; assign: string | null; initial: string }) {
  const { router, tab, assign, initial } = args;
  const [search, setSearch] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const onChange = useCallback(
    (value: string) => {
      setSearch(value);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        router.replace(buildReplacementsUrl({ tab, q: value, assign }), { scroll: false });
      }, URL_SYNC_DELAY_MS);
    },
    [router, tab, assign],
  );

  return { search, onChange };
}
