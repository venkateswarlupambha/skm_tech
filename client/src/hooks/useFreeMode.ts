import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

/**
 * Whether Teamware is running free (no Stripe configured). Read once from the
 * public /api/billing/plans endpoint and shared across the app.
 * Defaults to true until the server answers, because free is the current mode.
 */
let cached: boolean | null = null;
let pending: Promise<boolean> | null = null;

function load(): Promise<boolean> {
  if (!pending) {
    pending = apiFetch<{ freeMode?: boolean }>('/api/billing/plans')
      .then((res) => (cached = res.freeMode !== false))
      .catch(() => (cached = true));
  }
  return pending;
}

/** null until the server has answered. */
export function useFreeModeStatus(): boolean | null {
  const [free, setFree] = useState<boolean | null>(cached);
  useEffect(() => {
    let alive = true;
    load().then((v) => { if (alive) setFree(v); });
    return () => { alive = false; };
  }, []);
  return free;
}

export function useFreeMode(): boolean {
  return useFreeModeStatus() ?? true;
}
