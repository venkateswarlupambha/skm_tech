import React, { useEffect, useState } from 'react';
import { Copy, KeyRound, ShieldCheck, ShieldOff } from 'lucide-react';
import { apiFetch } from '../api/client';
import { AlertBanner, LoadingSpinner, PageHeader } from '../components/UI';
import { useAuth } from '../context/AuthContext';

interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  backupCodesRemaining: number;
  requiredByCompany: boolean;
}

/**
 * Account security: TOTP two-factor authentication with an authenticator
 * app (Google/Microsoft Authenticator, 1Password…). Setup uses a manually
 * entered setup key; backup codes are shown once and each works once.
 */
export function SecurityPage() {
  const { refreshUser } = useAuth();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Setup flow
  const [setupPassword, setSetupPassword] = useState('');
  const [setupKey, setSetupKey] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState('');
  const [confirmCode, setConfirmCode] = useState('');

  // Disable / regenerate flow
  const [actionPassword, setActionPassword] = useState('');
  const [actionCode, setActionCode] = useState('');

  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const load = async () => {
    try {
      setStatus(await apiFetch<TwoFactorStatus>('/api/auth/2fa/status'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const startSetup = () => run(async () => {
    const res = await apiFetch<{ setupKey: string; otpauthUri: string }>('/api/auth/2fa/setup', {
      method: 'POST',
      body: JSON.stringify({ password: setupPassword }),
    });
    setSetupKey(res.setupKey);
    setOtpauthUri(res.otpauthUri);
    setSetupPassword('');
  });

  const confirmSetup = () => run(async () => {
    const res = await apiFetch<{ backupCodes: string[] }>('/api/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify({ code: confirmCode }),
    });
    setBackupCodes(res.backupCodes);
    setSetupKey(null);
    setConfirmCode('');
    setSuccess('Two-factor authentication is now on. Save your backup codes below — they are shown only once.');
    await load();
    await refreshUser();
  });

  const disable = () => run(async () => {
    await apiFetch('/api/auth/2fa/disable', {
      method: 'POST',
      body: JSON.stringify({ password: actionPassword, code: actionCode }),
    });
    setActionPassword('');
    setActionCode('');
    setBackupCodes(null);
    setSuccess('Two-factor authentication has been turned off.');
    await load();
    await refreshUser();
  });

  const regenerate = () => run(async () => {
    const res = await apiFetch<{ backupCodes: string[] }>('/api/auth/2fa/backup-codes', {
      method: 'POST',
      body: JSON.stringify({ password: actionPassword, code: actionCode }),
    });
    setBackupCodes(res.backupCodes);
    setActionPassword('');
    setActionCode('');
    setSuccess('New backup codes created. Your old codes no longer work — save these now, they are shown only once.');
    await load();
  });

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Account security"
        subtitle="Two-factor authentication adds a code from your phone on top of your password, so a stolen password alone cannot sign in as you."
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      {status?.requiredByCompany && !status.enabled && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-900">
          Your company requires two-factor authentication for owners and admins. Please set it up now.
        </div>
      )}

      <div className="card p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-3">
          {status?.enabled
            ? <ShieldCheck className="w-8 h-8 text-emerald-600" />
            : <ShieldOff className="w-8 h-8 text-slate-400" />}
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Two-factor authentication is {status?.enabled ? 'on' : 'off'}
            </h2>
            <p className="text-sm text-slate-500">
              {status?.enabled
                ? `Authenticator app connected${status.enabledAt ? ` since ${status.enabledAt.slice(0, 10)}` : ''}. ${status.backupCodesRemaining} backup code${status.backupCodesRemaining === 1 ? '' : 's'} remaining.`
                : 'Use Google Authenticator, Microsoft Authenticator, 1Password, or any authenticator app.'}
            </p>
          </div>
        </div>

        {!status?.enabled && !setupKey && (
          <form
            onSubmit={(e) => { e.preventDefault(); startSetup(); }}
            className="space-y-3 max-w-sm"
          >
            <div>
              <label htmlFor="setup-password" className="label">Enter your password to begin</label>
              <input
                id="setup-password" type="password" required autoComplete="current-password"
                value={setupPassword} onChange={(e) => setSetupPassword(e.target.value)}
                className="input" placeholder="Your password"
              />
            </div>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Please wait…' : 'Set up two-factor authentication'}
            </button>
          </form>
        )}

        {!status?.enabled && setupKey && (
          <div className="space-y-4">
            <ol className="list-decimal ml-5 space-y-2 text-sm text-slate-700">
              <li>Open your authenticator app and choose <strong>Add account</strong> → <strong>Enter a setup key</strong> (manual entry).</li>
              <li>Account name: <strong>Teamware</strong>. Key type: <strong>Time-based</strong>.</li>
              <li>Type this setup key exactly:</li>
            </ol>
            <div className="flex items-center gap-2 flex-wrap">
              <code className="text-lg font-bold tracking-wider bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 select-all">
                {setupKey}
              </code>
              <button
                type="button"
                className="btn-secondary inline-flex items-center gap-1.5"
                onClick={() => navigator.clipboard?.writeText(setupKey.replace(/\s/g, ''))}
              >
                <Copy className="w-4 h-4" /> Copy key
              </button>
            </div>
            <p className="text-xs text-slate-500 break-all">
              On this device you can also open this link in your authenticator app:{' '}
              <a href={otpauthUri} className="text-brand font-semibold hover:underline">Add Teamware to authenticator</a>
            </p>
            <form
              onSubmit={(e) => { e.preventDefault(); confirmSetup(); }}
              className="space-y-3 max-w-sm"
            >
              <div>
                <label htmlFor="confirm-code" className="label">Enter the 6-digit code from the app</label>
                <input
                  id="confirm-code" type="text" required inputMode="numeric" autoComplete="one-time-code"
                  pattern="[0-9 ]*" maxLength={7}
                  value={confirmCode} onChange={(e) => setConfirmCode(e.target.value)}
                  className="input text-lg tracking-[0.3em] text-center" placeholder="000000"
                />
              </div>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="btn-primary">
                  {busy ? 'Checking…' : 'Confirm and turn on'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setSetupKey(null)}>Cancel</button>
              </div>
            </form>
          </div>
        )}

        {backupCodes && (
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4" /> Your backup codes — save them now
            </h3>
            <p className="text-sm text-slate-600">
              If you lose your phone, each code lets you sign in once. Keep them somewhere safe,
              like a password manager. They will not be shown again.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {backupCodes.map((c) => (
                <code key={c} className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-center font-bold tracking-wider select-all">{c}</code>
              ))}
            </div>
            <button
              type="button"
              className="btn-secondary inline-flex items-center gap-1.5"
              onClick={() => navigator.clipboard?.writeText(backupCodes.join('\n'))}
            >
              <Copy className="w-4 h-4" /> Copy all codes
            </button>
          </div>
        )}

        {status?.enabled && (
          <div className="border-t border-slate-100 pt-4 space-y-3 max-w-sm">
            <h3 className="text-sm font-semibold text-slate-900">Manage two-factor authentication</h3>
            <p className="text-sm text-slate-500">
              To turn it off or create new backup codes, enter your password and a current
              authenticator (or backup) code.
            </p>
            <div>
              <label htmlFor="action-password" className="label">Password</label>
              <input
                id="action-password" type="password" autoComplete="current-password"
                value={actionPassword} onChange={(e) => setActionPassword(e.target.value)}
                className="input" placeholder="Your password"
              />
            </div>
            <div>
              <label htmlFor="action-code" className="label">Authenticator or backup code</label>
              <input
                id="action-code" type="text" autoComplete="one-time-code"
                value={actionCode} onChange={(e) => setActionCode(e.target.value)}
                className="input" placeholder="000000"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !actionPassword || !actionCode} onClick={regenerate} className="btn-secondary">
                Create new backup codes
              </button>
              <button
                type="button" disabled={busy || !actionPassword || !actionCode} onClick={disable}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-sm font-semibold cursor-pointer disabled:opacity-50"
              >
                Turn off two-factor authentication
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
