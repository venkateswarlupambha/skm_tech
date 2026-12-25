import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { AuthUser, PublicSettings } from '../types';
import { ALL_FEATURES_ON, FeatureKey, FeatureToggles, normaliseFeatures } from '../config/features';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  publicSettings: PublicSettings;
  unreadNotifications: number;
  login: (identifier: string, password: string) => Promise<{ user?: AuthUser; twoFactorChallengeToken?: string }>;
  loginTwoFactor: (challengeToken: string, code: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshPublicSettings: () => Promise<void>;
  hasPerm: (resource: string, action: string) => boolean;
  /** Owner/Admin/Manager: sees company-wide people management screens. */
  canManagePeople: boolean;
  /** Owner/Admin: company settings, billing, import. */
  isOwnerOrAdmin: boolean;
  features: FeatureToggles;
  featureEnabled: (key: FeatureKey) => boolean;
  signup: (input: { companyName: string; fullName: string; email: string; password: string }) => Promise<AuthUser>;
}

const DEFAULT_PUBLIC: PublicSettings = {
  companyName: 'Teamware',
  hasLogo: false,
  brandColor: '#2563eb',
  country: 'United Kingdom',
  currency: 'GBP',
  timezone: 'Europe/London',
  dateFormat: 'DD/MM/YYYY',
  timeFormat: '24h',
  weekStartDay: 'monday',
  calendarMinYear: 2000,
  calendarMaxYear: 2100,
  features: ALL_FEATURES_ON,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [publicSettings, setPublicSettings] = useState<PublicSettings>(DEFAULT_PUBLIC);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const refreshPublicSettings = useCallback(async () => {
    try {
      const s = await apiFetch<PublicSettings>('/api/admin/public-settings');
      setPublicSettings(s);
    } catch {
      // keep default
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(data.user);
      setUnreadNotifications(data.user.unreadNotifications ?? 0);
    } catch {
      setUser(null);
      setUnreadNotifications(0);
    }
  }, []);

  useEffect(() => {
    const colour = publicSettings.brandColor;
    if (colour && /^#[0-9a-fA-F]{6}$/.test(colour)) {
      document.documentElement.style.setProperty('--brand', colour);
    }
    document.title = publicSettings.companyName === 'Teamware'
      ? 'Teamware — People management, made simple'
      : `${publicSettings.companyName} · Teamware`;
  }, [publicSettings.brandColor, publicSettings.companyName]);

  useEffect(() => {
    (async () => {
      await Promise.all([refreshPublicSettings(), refreshUser()]);
      setLoading(false);
    })();
  }, [refreshPublicSettings, refreshUser]);

  const login = async (identifier: string, password: string) => {
    const data = await apiFetch<{ user?: AuthUser; twoFactorRequired?: boolean; challengeToken?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    if (data.twoFactorRequired && data.challengeToken) {
      // No session yet — the code step must pass first.
      return { twoFactorChallengeToken: data.challengeToken };
    }
    setUser(data.user ?? null);
    await Promise.all([refreshUser(), refreshPublicSettings()]);
    return { user: data.user };
  };

  const loginTwoFactor = async (challengeToken: string, code: string): Promise<AuthUser> => {
    const data = await apiFetch<{ user: AuthUser }>('/api/auth/login/2fa', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    });
    setUser(data.user);
    await Promise.all([refreshUser(), refreshPublicSettings()]);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setUnreadNotifications(0);
    }
  };

  const hasPerm = useCallback(
    (resource: string, action: string) => {
      if (!user) return false;
      if (user.roleName === 'admin' || user.roleName === 'owner') return true;
      return user.permissions.includes(`${resource}:${action}`) || user.permissions.includes(`${resource}:manage`);
    },
    [user]
  );

  const canManagePeople = Boolean(
    user && (user.roleName === 'owner' || user.roleName === 'admin' || user.roleName === 'manager')
  );
  const isOwnerOrAdmin = Boolean(user && (user.roleName === 'owner' || user.roleName === 'admin'));

  const features = normaliseFeatures(publicSettings.features);
  const featureEnabled = useCallback((key: FeatureKey) => features[key], [publicSettings.features]); // eslint-disable-line react-hooks/exhaustive-deps

  const signup = async (input: { companyName: string; fullName: string; email: string; password: string }): Promise<AuthUser> => {
    const data = await apiFetch<{ user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setUser(data.user);
    await Promise.all([refreshUser(), refreshPublicSettings()]);
    return data.user;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        publicSettings,
        unreadNotifications,
        login,
        loginTwoFactor,
        logout,
        refreshUser,
        refreshPublicSettings,
        hasPerm,
        canManagePeople,
        isOwnerOrAdmin,
        features,
        featureEnabled,
        signup,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
