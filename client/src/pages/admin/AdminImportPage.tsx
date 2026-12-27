import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, Check, CheckCircle2, ChevronDown, Download, FileSpreadsheet, RotateCcw, Upload, XCircle,
} from 'lucide-react';
import { apiFetch, formatUkDate } from '../../api/client';
import { AlertBanner, PageHeader } from '../../components/UI';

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
Jane Smith,jane.smith@example.co.uk,EMP-0101,Operations,Care Assistant,full_time,active,01/04/2023,
Old Employee,old.employee@example.co.uk,EMP-0042,Engineering,Technician,full_time,terminated,15/01/2021,31/03/2024`;

/** The three columns every row needs, explained in plain words. */
const REQUIRED = [
  { col: 'full_name', what: 'Their full name', example: 'Jane Smith' },
  { col: 'email', what: 'Their email address', example: 'jane@company.co.uk' },
  { col: 'start_date', what: 'The day they started', example: '01/04/2023' },
];

const OPTIONAL = [
  { col: 'employee_code', what: 'Your staff number. Left blank, Teamware makes one.', example: 'EMP-0101' },
  { col: 'phone', what: 'Phone number', example: '07123 456789' },
  { col: 'department', what: 'Department name or code', example: 'Operations' },
  { col: 'job_title', what: 'Job title', example: 'Care Assistant' },
  { col: 'manager_email', what: 'Email of their manager, if already in Teamware', example: 'sam@company.co.uk' },
  { col: 'employment_type', what: 'full_time, part_time, contract, intern or temporary', example: 'full_time' },
  { col: 'employment_status', what: 'active for current staff, terminated for leavers', example: 'active' },
  { col: 'end_date', what: 'Leaving date, for people who have left', example: '31/03/2024' },
  { col: 'probation_end_date', what: 'When probation ends', example: '30/06/2023' },
  { col: 'address', what: 'Home address (put it in quotes if it has commas)', example: '"1 High St, London"' },
  { col: 'emergency_contact_name / _phone', what: 'Emergency contact', example: 'John Smith' },
  { col: 'ni_number', what: 'National Insurance number', example: 'QQ123456C' },
  { col: 'right_to_work_status', what: 'Right-to-work check result', example: 'Verified' },
  { col: 'visa_type / visa_expiry_date', what: 'Visa details, for expiry reminders', example: '31/12/2027' },
  { col: 'passport_expiry_date', what: 'Passport expiry, for reminders', example: '15/08/2030' },
];

type Step = 1 | 2 | 3 | 4;

function Stepper({ step }: { step: Step }) {
  const steps = ['Get your list ready', 'Upload it', 'Check it', 'Done'];
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 mb-6" aria-label="Import steps">
      {steps.map((label, i) => {
        const n = (i + 1) as Step;
        const done = n < step;
        const current = n === step;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={current ? 'step' : undefined}>
            <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
              done ? 'bg-emerald-600 text-white' : current ? 'bg-brand text-white' : 'bg-slate-200 text-slate-500'}`}>
              {done ? <Check className="w-4 h-4" /> : n}
            </span>
            <span className={`text-sm ${current ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{label}</span>
            {i < steps.length - 1 && <span className="w-6 sm:w-10 h-px bg-slate-300 mx-1" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

function countRows(text: string): number {
  return Math.max(0, text.trim().split(/\r?\n/).filter((l) => l.trim()).length - 1);
}

export function AdminImportPage() {
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const [csvText, setCsvText] = useState('');
  const [filename, setFilename] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const [createAccounts, setCreateAccounts] = useState(false);
  const [rejectOnAnyError, setRejectOnAnyError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const step: Step = result ? 4 : preview ? 3 : csvText.trim() ? 2 : 1;
  const rows = countRows(csvText);

  const reset = () => {
    setCsvText(''); setFilename(''); setPreview(null); setResult(null); setError(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const loadText = (text: string, name: string) => {
    setCsvText(text); setFilename(name); setPreview(null); setResult(null); setError(null);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
      setError('Please choose a .csv file. In Excel or Google Sheets, use File → Save as / Download → CSV.');
      return;
    }
    loadText(await file.text(), file.name);
  };

  const check = async () => {
    setBusy(true); setError(null);
    try {
      const res = await apiFetch<{ preview: Preview }>('/api/imports/employees/preview', {
        method: 'POST', body: JSON.stringify({ csvText }),
      });
      if (res.preview.missingHeaders.length) {
        setError(`Your file is missing these columns: ${res.preview.missingHeaders.join(', ')}. Download the template and copy your data into it.`);
        return;
      }
      setPreview(res.preview);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check the file. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (!preview) return;
    setBusy(true); setError(null);
    try {
      const res = await apiFetch<CommitResult>('/api/imports/employees/commit', {
        method: 'POST',
        body: JSON.stringify({ csvText, filename: filename || 'pasted.csv', createAccounts, rejectOnAnyError }),
      });
      setResult(res);
      setPreview(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed. Nothing was saved.');
    } finally {
      setBusy(false);
    }
  };

  const blockedByAllOrNothing = !!preview && rejectOnAnyError && preview.errorRows > 0;

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Import employees"
        subtitle="Add many people at once from a spreadsheet, including people who left years ago. Nothing is saved until you press Add."
      />
      <Stepper step={step} />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />

      {/* Step 4: done */}
      {result && (
        <section className="card p-6" aria-label="Import result">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {result.imported} {result.imported === 1 ? 'person' : 'people'} added
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {result.skipped > 0 && <>{result.skipped} row{result.skipped === 1 ? ' was' : 's were'} skipped because of problems. </>}
                {result.createdAccounts > 0
                  ? <>{result.createdAccounts} login{result.createdAccounts === 1 ? '' : 's'} created. Open each person’s record to send them their invite link.</>
                  : 'They can now be found under Employees.'}
              </p>
            </div>
          </div>
          {result.employees.length > 0 && (
            <ul className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
              {result.employees.map((e) => (
                <li key={e.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span><strong>{e.fullName}</strong> <span className="text-slate-500">· {e.employeeCode} · {e.email}</span></span>
                  <button type="button" onClick={() => navigate(`/people/${e.id}`)} className="text-sm font-semibold text-brand hover:underline">
                    Open record
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => navigate('/people')} className="btn-primary">Go to Employees</button>
            <button type="button" onClick={reset} className="btn-secondary"><RotateCcw className="w-4 h-4" /> Import another file</button>
          </div>
        </section>
      )}

      {/* Step 3: check results */}
      {preview && (
        <section className="card p-6" aria-label="Check results">
          <h2 className="text-lg font-bold text-slate-900">Here’s what we found in {filename || 'your list'}</h2>
          <div className="mt-4 grid sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-3xl font-bold text-emerald-700">{preview.validRows}</p>
              <p className="text-sm text-emerald-800">{preview.validRows === 1 ? 'person is' : 'people are'} ready to add</p>
            </div>
            <div className={`rounded-xl border p-4 ${preview.errorRows ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
              <p className={`text-3xl font-bold ${preview.errorRows ? 'text-rose-700' : 'text-slate-400'}`}>{preview.errorRows}</p>
              <p className={`text-sm ${preview.errorRows ? 'text-rose-800' : 'text-slate-500'}`}>
                {preview.errorRows === 1 ? 'row needs' : 'rows need'} fixing{preview.errorRows ? ' — these will be skipped' : ''}
              </p>
            </div>
          </div>
          {preview.unknownHeaders.length > 0 && (
            <p className="mt-3 text-sm text-amber-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              These columns aren’t recognised and will be ignored: {preview.unknownHeaders.join(', ')}.
            </p>
          )}

          <div className="mt-5 border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[26rem] overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Row</th>
                    <th className="px-4 py-2.5 font-medium">Person</th>
                    <th className="px-4 py-2.5 font-medium">Started</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((r) => (
                    <tr key={r.rowNumber} className={r.status === 'error' ? 'bg-rose-50/60' : ''}>
                      <td className="px-4 py-3 text-slate-400 align-top">{r.rowNumber}</td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900">{r.fullName || '—'}</div>
                        <div className="text-slate-500 text-xs">{r.email}{r.employeeCode ? ` · ${r.employeeCode}` : ''}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap align-top">{r.startDate ? formatUkDate(r.startDate) : '—'}</td>
                      <td className="px-4 py-3 align-top">
                        {r.status === 'valid'
                          ? <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium"><CheckCircle2 className="w-4 h-4" /> Ready</span>
                          : <span className="inline-flex items-center gap-1.5 text-rose-700 font-medium"><XCircle className="w-4 h-4" /> Needs fixing</span>}
                        {r.errors.map((e) => <div key={e} className="text-rose-700 text-xs mt-1">{e}</div>)}
                        {r.warnings.map((w) => <div key={w} className="text-amber-700 text-xs mt-1">{w}</div>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {preview.errorRows > 0 && (
            <p className="mt-3 text-sm text-slate-600">
              To include the rows that need fixing, correct them in your spreadsheet, save it as CSV again and upload it.
            </p>
          )}

          {blockedByAllOrNothing && (
            <p className="mt-3 text-sm text-rose-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              You chose “all or nothing”, so nobody can be added until every row is fixed.
            </p>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={runImport} disabled={busy || preview.validRows === 0 || blockedByAllOrNothing} className="btn-primary !px-5">
              <CheckCircle2 className="w-4 h-4" />
              {busy ? 'Adding…' : `Add ${preview.validRows} ${preview.validRows === 1 ? 'person' : 'people'}`}
            </button>
            <button type="button" onClick={() => setPreview(null)} disabled={busy} className="btn-secondary">Back</button>
            <button type="button" onClick={reset} disabled={busy} className="btn-secondary"><RotateCcw className="w-4 h-4" /> Start again</button>
          </div>
        </section>
      )}

      {/* Steps 1 & 2 */}
      {!preview && !result && (
        <div className="space-y-5">
          <section className="card p-6" aria-label="Step 1: get your list ready">
            <h2 className="text-lg font-bold text-slate-900">1. Get your list ready</h2>
            <p className="text-sm text-slate-600 mt-1">
              Download the template, open it in Excel or Google Sheets, and put one person on each row.
              Then save it as a <strong>.csv</strong> file.
            </p>
            <a href="/api/imports/employees/template" className="btn-primary mt-4">
              <Download className="w-4 h-4" /> Download template
            </a>

            <h3 className="text-sm font-semibold text-slate-900 mt-6">Only 3 columns are required</h3>
            <div className="mt-2 border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500 text-left">
                  <tr><th className="px-4 py-2 font-medium">Column</th><th className="px-4 py-2 font-medium">What to put</th><th className="px-4 py-2 font-medium hidden sm:table-cell">Example</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {REQUIRED.map((r) => (
                    <tr key={r.col}>
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-900">{r.col}</td>
                      <td className="px-4 py-2.5 text-slate-700">{r.what}</td>
                      <td className="px-4 py-2.5 text-slate-500 hidden sm:table-cell">{r.example}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-slate-600 mt-3">
              Dates can be written as <strong>DD/MM/YYYY</strong> (for example 01/04/2023). Old dates are fine.
            </p>

            <details className="group mt-4">
              <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden text-sm font-semibold text-brand inline-flex items-center gap-1">
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" /> More columns you can add (optional)
              </summary>
              <div className="mt-3 border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {OPTIONAL.map((r) => (
                      <tr key={r.col}>
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-900 align-top whitespace-nowrap">{r.col}</td>
                        <td className="px-4 py-2.5 text-slate-700">{r.what}</td>
                        <td className="px-4 py-2.5 text-slate-500 hidden sm:table-cell whitespace-nowrap">{r.example}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-slate-600 mt-3">
                For people who have left, fill in <span className="font-mono text-xs">end_date</span>; they are added as leavers
                with their history in the right years, and they don’t get a login.
              </p>
            </details>
          </section>

          <section className="card p-6" aria-label="Step 2: upload your list">
            <h2 className="text-lg font-bold text-slate-900">2. Upload your list</h2>

            {!csvText.trim() ? (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); void onFile(e.dataTransfer.files?.[0]); }}
                className={`mt-4 rounded-xl border-2 border-dashed p-8 text-center transition-colors ${dragging ? 'border-brand bg-indigo-50' : 'border-slate-300 bg-slate-50'}`}
              >
                <Upload className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
                <p className="mt-3 text-sm text-slate-700">Drag your CSV file here, or</p>
                <label className="btn-secondary mt-3 cursor-pointer">
                  Choose file
                  <input ref={fileInput} type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
                </label>
                <p className="mt-4 text-sm">
                  <button type="button" onClick={() => loadText(SAMPLE, 'example.csv')} className="font-semibold text-brand hover:underline">
                    Or try it with example data
                  </button>
                </p>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <FileSpreadsheet className="w-8 h-8 text-emerald-600 shrink-0" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900 truncate">{filename || 'Pasted list'}</p>
                  <p className="text-sm text-slate-500">{rows} {rows === 1 ? 'person' : 'people'} found</p>
                </div>
                <button type="button" onClick={reset} className="btn-secondary">Choose a different file</button>
              </div>
            )}

            <details className="group mt-4">
              <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden text-sm text-slate-600 inline-flex items-center gap-1">
                <ChevronDown className="w-4 h-4 transition-transform group-open:rotate-180" /> Paste the data instead
              </summary>
              <textarea
                value={csvText}
                onChange={(e) => loadText(e.target.value, filename || 'pasted.csv')}
                rows={8}
                aria-label="CSV data"
                placeholder={'full_name,email,start_date\nJane Smith,jane@company.co.uk,01/04/2023'}
                className="mt-2 w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono bg-white"
              />
            </details>

            <fieldset className="mt-5 space-y-3">
              <legend className="text-sm font-semibold text-slate-900 mb-1">Options</legend>
              <label className="flex items-start gap-3 text-sm cursor-pointer">
                <input type="checkbox" className="mt-1" checked={createAccounts} onChange={(e) => setCreateAccounts(e.target.checked)} />
                <span>
                  <span className="font-medium text-slate-900">Create logins for current staff</span>
                  <span className="block text-slate-500">Afterwards, send each person their invite link from their record. They choose their own password. Leavers never get a login.</span>
                </span>
              </label>
              <label className="flex items-start gap-3 text-sm cursor-pointer">
                <input type="checkbox" className="mt-1" checked={rejectOnAnyError} onChange={(e) => setRejectOnAnyError(e.target.checked)} />
                <span>
                  <span className="font-medium text-slate-900">All or nothing</span>
                  <span className="block text-slate-500">If any row has a problem, add nobody. Leave this off to add the good rows and skip the rest.</span>
                </span>
              </label>
            </fieldset>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" onClick={check} disabled={busy || !csvText.trim()} className="btn-primary !px-5">
                {busy ? 'Checking…' : 'Check my list'}
              </button>
              <span className="text-sm text-slate-500">Nothing is saved yet. You’ll see the results first.</span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
