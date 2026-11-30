import { useEffect, useRef } from 'react';

export function useRefreshOnFocus(refresh: () => void | Promise<void>, intervalMs = 60000) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    const run = () => {
      void refreshRef.current();
    };
    window.addEventListener('focus', run);
    const timer = window.setInterval(run, intervalMs);
    return () => {
      window.removeEventListener('focus', run);
      window.clearInterval(timer);
    };
  }, [intervalMs]);
}
