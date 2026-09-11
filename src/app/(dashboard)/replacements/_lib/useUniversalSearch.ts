import { useCallback, useEffect, useRef, useState } from 'react';
import type { useRouter } from 'next/navigation';
import { buildReplacementsUrl, type ReplacementUrlState } from './replacementsUrl';

type Router = ReturnType<typeof useRouter>;

const URL_SYNC_DELAY_MS = 350;

/**
 * Universal search value for the combined page, mirrored to `?q=` from the
 * change handler (debounced) rather than an effect, so the address bar and a
 * shared link keep the plate the user was looking for.
 */
export function useUniversalSearch(args: { router: Router; tab: string; assign: string | null; initial: string; status?: string; ready?: boolean }) {
  const { router, tab, assign, initial, status, ready } = args;
  const [search, setSearch] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<ReplacementUrlState | null>(null);
  const requested = useRef<string[]>([]);
  const source = buildReplacementsUrl({ tab, assign, status, ready, q: initial });

  // Acknowledging our own async replace must not erase keystrokes entered
  // since it was sent. Only external navigation (including Back) resets input.
  // react-doctor-disable-next-line react-doctor/no-derived-state-effect -- this is external router-to-editable-input synchronization; deriving directly would discard local keystrokes during the debounce. Back navigation is regression-tested.
  useEffect(() => {
    const acknowledged = requested.current.indexOf(source);
    if (acknowledged >= 0) {
      requested.current.splice(0, acknowledged + 1);
      if (pending.current && buildReplacementsUrl(pending.current) === source) pending.current = null;
      return;
    }
    requested.current = [];
    pending.current = null;
    if (timer.current) clearTimeout(timer.current);
    setSearch(initial); // react-doctor-disable-line react-doctor/no-derived-state -- editable debounce draft, not a pure derived value; external Back navigation must replace unsent input
  }, [initial, source]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const navigate = useCallback((patch: Partial<ReplacementUrlState>) => {
    if (timer.current) clearTimeout(timer.current);
    const next = { ...(pending.current ?? { tab, assign, status, ready, q: search }), ...patch };
    pending.current = next;
    const url = buildReplacementsUrl(next);
    requested.current.push(url);
    router.replace(url, { scroll: false });
  }, [router, tab, assign, status, ready, search]);

  const onChange = useCallback(
    (value: string) => {
      setSearch(value);
      if (pending.current) pending.current = { ...pending.current, q: value };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        navigate({ q: value });
      }, URL_SYNC_DELAY_MS);
    },
    [navigate],
  );

  return { search, onChange, navigate };
}
