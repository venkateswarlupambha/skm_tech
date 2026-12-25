import React, { useEffect, useState } from 'react';
import { Moon, Sun, MonitorSmartphone, Bell, Mail } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ThemePreference, useTheme } from '../context/ThemeContext';
import { AlertBanner } from './UI';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: MonitorSmartphone },
];

/** Personal appearance + notification preferences (every role). */
export function PersonalSettings() {
  const { user, refreshUser } = useAuth();
  const { preference, setPreference } = useTheme();
  const [notifyEmail, setNotifyEmail] = useState(true);
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    setNotifyEmail(user?.notifyEmail !== false);
    setNotifyInApp(user?.notifyInApp !== false);
  }, [user?.notifyEmail, user?.notifyInApp]);

  const saveNotifications = async (next: { notifyEmail?: boolean; notifyInApp?: boolean }) => {
    setError(null);
    try {
      await apiFetch('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify(next) });
      setSuccess('Preferences saved.');
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences');
    }
  };

  return (
    <div className="space-y-4">
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />
      <div>
        <div className="label">Appearance</div>
        <div className="inline-flex rounded-xl border border-slate-300 overflow-hidden" role="group" aria-label="Theme">
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = preference === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setPreference(opt.value)}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold cursor-pointer ${active ? 'bg-brand text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                <Icon className="w-4 h-4" /> {opt.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-slate-500 mt-1.5">System follows your device’s light/dark setting. Saved to your account.</p>
      </div>
      <div className="space-y-2">
        <div className="label">Notifications</div>
        <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={notifyInApp}
            onChange={(e) => { setNotifyInApp(e.target.checked); void saveNotifications({ notifyInApp: e.target.checked }); }}
          />
          <Bell className="w-4 h-4 text-slate-400" /> In-app notifications
        </label>
        <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={notifyEmail}
            onChange={(e) => { setNotifyEmail(e.target.checked); void saveNotifications({ notifyEmail: e.target.checked }); }}
          />
          <Mail className="w-4 h-4 text-slate-400" /> Email notifications
        </label>
        <p className="text-xs text-slate-500">Important account and security emails are always sent.</p>
      </div>
    </div>
  );
}
