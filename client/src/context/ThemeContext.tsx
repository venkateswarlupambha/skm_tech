import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { useAuth } from './AuthContext';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'teamware-theme';

export function readStoredTheme(): ThemePreference {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* private mode */ }
  return 'system';
}

export function resolveTheme(pref: ThemePreference): ResolvedTheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Dark / light / system theme. Persisted in localStorage for instant
 * pre-paint application (see index.html) and, when signed in, on the user
 * record via PATCH /api/auth/preferences so it follows them across devices.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readStoredTheme());
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(readStoredTheme()));
  const syncedUserId = useRef<number | null>(null);

  // Server preference wins once per signed-in user (cross-device).
  useEffect(() => {
    if (user && syncedUserId.current !== user.userId) {
      syncedUserId.current = user.userId;
      if (user.themePreference && user.themePreference !== preference) {
        setPreferenceState(user.themePreference);
      }
    }
    if (!user) syncedUserId.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.userId, user?.themePreference]);

  useEffect(() => {
    const apply = () => {
      const next = resolveTheme(preference);
      setResolved(next);
      document.documentElement.classList.toggle('dark', next === 'dark');
      document.documentElement.style.colorScheme = next;
    };
    apply();
    try { window.localStorage.setItem(THEME_STORAGE_KEY, preference); } catch { /* ignore */ }
    if (preference !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [preference]);

  const setPreference = useCallback((pref: ThemePreference) => {
    setPreferenceState(pref);
    if (user) {
      void apiFetch('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ themePreference: pref }),
      }).catch(() => { /* localStorage still applies on this device */ });
    }
  }, [user]);

  const toggle = useCallback(() => {
    setPreference(resolved === 'dark' ? 'light' : 'dark');
  }, [resolved, setPreference]);

  return (
    <ThemeContext.Provider value={{ preference, resolved, setPreference, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
