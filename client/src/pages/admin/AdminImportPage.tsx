import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileUp, Play, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch, formatUkDate } from '../../api/client';
import { AlertBanner, EmptyState, PageHeader, StatusBadge } from '../../components/UI';

interface PreviewRow {
  rowNumber: number; fullName: string; email: string; employeeCode: string; startDate: string;
  status: 'valid' | 'error'; errors: string[]; warnings: string[];
}
interface Preview {
  totalRows: number; validRows: number; errorRows: number; rows: PreviewRow[];
  unknownHeaders: string[]; missingHeaders: string[];
}
interface CommitResult {
  imported: number; skipped: number; createdAccounts: number;
  employees: Array<{ id: number; employeeCode: string; fullName: string; email: string; username: string | null }>;
}

const SAMPLE = `full_name,email,employee_code,department,job_title,employment_type,employment_status,start_date,end_date
Jane Smith,jane.smith@example.co.uk,SKM-0101,Operations,Care Assistant,full_time,active,01/04/2023,
Old Employee,old.employee@example.co.uk,SKM-0042,Engineering,Technician,full_time,terminated,15/01/2021,31/03/2024`;

export function AdminImportPage() {
  const navigate = useNavigate();
  const [csvText, setCsvText] = useState('');
  const [filename, setFilename] = useState('pasted.csv');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [createAccounts, setCreateAccounts] = useState(false);
  const [rejectOnAnyError, setRejectOnAnyError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setFilename(file.name);
    setCsvText(await file.text());
    setPreview(null); setResult(null);
  };

  const runPreview = async () => {
    setBusy(true); setError(null); setSuccess(null); setResult(null);
    try {
      const res = await apiFetch<{ preview: Preview }>('/api/imports/employees/preview', {
        method: 'POST', body: JSON.stringify({ csvText }),
      });
      setPreview(res.preview);
      if (res.preview.missingHeaders.length) {
        setError(`CSV is missing required column(s): ${res.preview.missingHeaders.join(', ')}. Download the template below.`);
      } else {
        setSuccess(`Dry-run complete: ${res.preview.validRows} valid row(s), ${res.preview.errorRows} row(s) with errors. Nothing has been imported yet.`);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Preview failed'); }
    finally { setBusy(false); }
  };

  const commit = async () => {
    if (!preview) return;
    const msg = rejectOnAnyError && preview.errorRows > 0
      ? 'There are error rows and "stop on any error" is on — the import will be rejected.'
      : `Import ${preview.validRows} employee(s) now? ${preview.errorRows} error row(s) will be skipped.`;
    if (!window.confirm(msg)) return;
    setBusy(true); setError(null); setSuccess(null);
    try {
      const res = await apiFetch<CommitResult>('/api/imports/employees/commit', {
        method: 'POST',
        body: JSON.stringify({ csvText, filename, createAccounts, rejectOnAnyError }),
      });
      setResult(res);
      setSuccess(`Imported ${res.imported} employee(s). ${res.skipped} row(s) skipped.${res.createdAccounts ? ` ${res.createdAccounts} login account(s) created — send each person their invite link from their employee record.` : ''}`);
      setPreview(null);
    } catch (err) { setError(err instanceof Error ? err.message : 'Import failed'); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader
        title="Import Historical Data"
        subtitle="Bulk-import employees from CSV — including people who joined or left years ago. Always dry-run first."
        actions={
          <a href="/api/imports/employees/template" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold hover:bg-slate-50">
            <Download className="w-4 h-4" /> Download CSV Template
          </a>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 shadow-xs" aria-label="CSV input">
          <h2 className="text-sm font-semibold text-slate-900 mb-1">1. Paste or upload your CSV</h2>
          <p className="text-xs text-slate-500 mb-3">
            Required columns: <strong>full_name</strong>, <strong>email</strong>, <strong>start_date</strong>.
            Dates can be UK format <strong>DD/MM/YYYY</strong> or YYYY-MM-DD — backdated years are fine.
            Optional: employee_code, phone, department (name or code), job_title, manager_email,
            employment_type, employment_status (active / terminated / archived…), end_date,
            probation_end_date, address, emergency contact, NI number, right-to-work and visa/passport expiry.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
              <FileUp className="w-4 h-4" /> Choose CSV file
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            <span className="text-xs text-slate-500">{filename}</span>
            <button type="button" onClick={() => { setCsvText(SAMPLE); setFilename('sample.csv'); setPreview(null); }}
              className="text-xs font-medium text-brand hover:underline">
              Load a sample to try it
            </button>
          </div>
          <textarea
            value={csvText}
            onChange={(e) => { setCsvText(e.target.value); setPreview(null); setResult(null); }}
            rows={12}
            aria-label="CSV data"
            placeholder={'full_name,email,start_date\nJane Smith,jane@example.co.uk,01/04/2023'}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono bg-white"
          />
          <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-600">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={createAccounts} onChange={(e) => setCreateAccounts(e.target.checked)} />
              Also create login accounts for active staff (they set their own password via invite link)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={rejectOnAnyError} onChange={(e) => setRejectOnAnyError(e.target.checked)} />
              Stop the whole import if any row has an error
            </label>
          </div>
          <div className="flex flex-wrap gap-2 mt-4">
            <button type="button" onClick={runPreview} disabled={busy || !csvText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">
              <Play className="w-4 h-4" /> {busy ? 'Checking…' : '2. Dry-Run Preview'}
            </button>
            <button type="button" onClick={commit} disabled={busy || !preview || preview.validRows === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg btn-brand text-sm font-semibold disabled:opacity-50">
              <CheckCircle2 className="w-4 h-4" /> 3. Import {preview ? `${preview.validRows} Valid Row(s)` : ''}
            </button>
          </div>
        </section>

        <aside className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs h-fit" aria-label="How it works">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">How it works</h2>
          <ol className="list-decimal ml-4 space-y-2 text-xs text-slate-600">
            <li><strong>Dry-run first.</strong> Every row is checked — duplicates, bad dates, unknown departments — and nothing is saved.</li>
            <li><strong>Fix or skip.</strong> Import valid rows only, or stop on any error.</li>
            <li><strong>History is preserved.</strong> Each person gets a backdated “hired” record (and “terminated” for leavers), so timelines and year folders line up.</li>
            <li><strong>No passwords in files.</strong> Login accounts, if created, are activated by a secure invite link.</li>
            <li>Documents and payslips for past years can then be uploaded into Employee → Year → Type folders.</li>
          </ol>
        </aside>
      </div>

      {preview && (
        <section className="mt-6 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden" aria-label="Import preview">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Dry-run report</h2>
            <span className="text-xs text-slate-500">{preview.totalRows} row(s) • {preview.validRows} valid • {preview.errorRows} with errors</span>
            {preview.unknownHeaders.length > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-amber-700">
                <AlertTriangle className="w-3.5 h-3.5" /> Ignored column(s): {preview.unknownHeaders.join(', ')}
              </span>
            )}
          </div>
          <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase sticky top-0">
                <tr><th className="px-4 py-2.5">Row</th><th className="px-4 py-2.5">Employee</th><th className="px-4 py-2.5">Start</th><th className="px-4 py-2.5">Result</th><th className="px-4 py-2.5">Errors / Warnings</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((r) => (
                  <tr key={r.rowNumber} className={r.status === 'error' ? 'bg-rose-50/50' : ''}>
                    <td className="px-4 py-2.5 text-slate-400">{r.rowNumber}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{r.fullName || '—'}{r.employeeCode ? ` (${r.employeeCode})` : ''}</div>
                      <div className="text-slate-500">{r.email}</div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{r.startDate ? formatUkDate(r.startDate) : '—'}</td>
                    <td className="px-4 py-2.5"><StatusBadge status={r.status === 'valid' ? 'approved' : 'rejected'} label={r.status} /></td>
                    <td className="px-4 py-2.5">
                      {r.errors.map((e) => <div key={e} className="text-rose-700">{e}</div>)}
                      {r.warnings.map((w) => <div key={w} className="text-amber-700">{w}</div>)}
                      {r.errors.length === 0 && r.warnings.length === 0 && <span className="text-slate-400">Ready to import</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {result && (
        <section className="mt-6 bg-white rounded-xl border border-emerald-200 shadow-xs p-4" aria-label="Import result">
          <h2 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Imported {result.imported} employee(s)
          </h2>
          {result.employees.length === 0 ? <EmptyState title="Nothing was imported" /> : (
            <ul className="divide-y divide-slate-100">
              {result.employees.map((e) => (
                <li key={e.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span><strong>{e.fullName}</strong> ({e.employeeCode}) • {e.email}{e.username ? ` • username: ${e.username}` : ''}</span>
                  <button type="button" onClick={() => navigate(`/admin/employees/${e.id}`)} className="text-xs font-semibold text-brand hover:underline">
                    Open record
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
