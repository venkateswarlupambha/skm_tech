import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/UI';
import { PersonalSettings } from '../components/PersonalSettings';

/** /my/settings — personal appearance + notification preferences. */
export function PersonalSettingsPage() {
  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader title="My settings" subtitle="Appearance and notifications, just for you." />
      <div className="card p-5">
        <PersonalSettings />
      </div>
      <div className="card p-5 flex items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900">Account security</div>
          <p className="text-xs text-slate-500 mt-0.5">Password and two-factor authentication.</p>
        </div>
        <Link to="/my/security" className="btn-secondary shrink-0">
          <ShieldCheck className="w-4 h-4" /> Open
        </Link>
      </div>
    </div>
  );
}
