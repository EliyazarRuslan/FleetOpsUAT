'use client';

import { useEffect, useState } from 'react';

/** Live connectivity flag. Lazily seeded from the navigator; the mobile shell
 *  renders a spinner until the client-side session check passes, so there is
 *  no SSR mismatch. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}
