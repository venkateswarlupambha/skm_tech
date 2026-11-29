import React, { useEffect, useMemo, useState } from 'react';
import { Upload, CheckCircle2, Download, CalendarDays, FileUp } from 'lucide-react';
import { apiFetch, formatDateTime } from '../../api/client';
import { AlertBanner, PageHeader, StatusBadge } from '../../components/UI';

type CalendarDay = { date: string; records: number; employees: number; total_work_minutes: number; late_count: number };

export function AdminTimesheetsPage() {
  const [imports, setImports] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);

  const [preview, setPreview] = useState<{ importId: number; filename: string; totalRows: number; headers: string[]; previewRows: Record<string, string>[] } | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<{ validCount: number; duplicateCount: number; errorCount: number; warningCount: number; issues: Array<{ rowNumber: number; severity: string; message: string }> } | null>(null);
  const [conflictMode, setConflictMode] = useState<'skip' | 'update' | 'merge'>('skip');
  const [busy, setBusy] = useState(false);

  const loadHistory = async () => {
    try {
      const res = await apiFetch<{ imports: Array<Record<string, unknown>> }>('/api/timesheets');
      setImports(res.imports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load import history');
    }
  };

  const loadCalendar = async () => {
    try {
      const res = await apiFetch<{ days: CalendarDay[] }>(`/api/timesheets/calendar?month=${month}`);
      setCalendarDays(res.days || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load timesheet calendar');
    }
  };

  useEffect(() => { loadHistory(); }, []);
  useEffect(() => { loadCalendar(); }, [month]);

  const handleUploadPreview = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null); setSuccess(null); setValidation(null); setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file);
      const res = await apiFetch<{ importId: number; filename: string; totalRows: number; headers: string[]; suggestedMapping: Record<string, string>; previewRows: Record<string, string>[] }>('/api/timesheets/preview', { method: 'POST', body: fd });
      setPreview(res); setMapping(res.suggestedMapping);
    } catch (err) { setError(err instanceof Error ? err.message : 'Failed to read spreadsheet'); }
    finally { setBusy(false); e.target.value = ''; }
  };

  const handleSimpleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    setBusy(true); setError(null);
    try {
      const fd = new FormData(); fd.append('file', file);
      await apiFetch('/api/timesheets/upload', { method: 'POST', body: fd });
      setSuccess(`Timesheet file uploaded: ${file.name}`);
      await loadHistory();
    } catch (err) { setError(err instanceof Error ? err.message : 'Upload failed'); }
    finally { setBusy(false); e.target.value = ''; }
  };

  const handleValidate = async () => {
    if (!preview) return; setBusy(true); setError(null);
    try { setValidation(await apiFetch(`/api/timesheets/${preview.importId}/validate`, { method: 'POST', body: JSON.stringify({ mapping }) })); }
    catch (err) { setError(err instanceof Error ? err.message : 'Validation failed'); }
    finally { setBusy(false); }
  };

  const handleConfirm = async () => {
    if (!preview) return; setBusy(true); setError(null);
    try {
      const res = await apiFetch<{ importedRows: number; updatedRows: number; skippedRows: number; errorRows: number }>(`/api/timesheets/${preview.importId}/confirm`, { method: 'POST', body: JSON.stringify({ conflictMode }) });
      setSuccess(`Import completed: ${res.importedRows} imported, ${res.updatedRows} updated, ${res.skippedRows} skipped, ${res.errorRows} errors.`);
      setPreview(null); setValidation(null); await loadHistory(); await loadCalendar();
    } catch (err) { setError(err instanceof Error ? err.message : 'Import failed'); }
    finally { setBusy(false); }
  };

  const mappingFields = [
    { key: 'employeeCode', label: 'Employee ID' }, { key: 'employeeName', label: 'Employee Name' }, { key: 'date', label: 'Date *' },
    { key: 'clockIn', label: 'Clock In' }, { key: 'clockOut', label: 'Clock Out' }, { key: 'breakMinutes', label: 'Break (mins)' },
    { key: 'totalHours', label: 'Total Hours' }, { key: 'shift', label: 'Shift' }, { key: 'department', label: 'Department' },
  ];

  const calendarMap = useMemo(() => new Map(calendarDays.map((d) => [d.date, d])), [calendarDays]);
  const monthStart = new Date(`${month}-01T00:00:00Z`);
  const year = monthStart.getUTCFullYear();
  const mIdx = monthStart.getUTCMonth();
  const firstDow = new Date(Date.UTC(year, mIdx, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, mIdx + 1, 0)).getUTCDate();
  const cells: Array<{ date?: string; day?: number }> = [];
  for (let i = 0; i < firstDow; i++) cells.push({});
  for (let d = 1; d <= daysInMonth; d++) { const date = `${month}-${String(d).padStart(2, '0')}`; cells.push({ date, day: d }); }

  return (
    <div>
      <PageHeader
        title="Timesheets"
        subtitle="Calendar view, secure timesheet file uploads, and CSV/XLSX import with validation"
        actions={
          <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer hover:bg-slate-50">
            <FileUp className="w-4 h-4" /> Upload Timesheet File
            <input type="file" accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg" onChange={handleSimpleUpload} className="hidden" disabled={busy} />
          </label>
        }
      />

      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><CalendarDays className="w-4 h-4 text-blue-600" /> Monthly Timesheet Calendar</div>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white" />
        </div>
        <div className="grid grid-cols-7 gap-px bg-slate-200 rounded-lg overflow-hidden text-xs">
          {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d) => <div key={d} className="bg-slate-50 px-2 py-2 font-semibold text-slate-500 text-center">{d}</div>)}
          {cells.map((c, i) => {
            const d = c.date ? calendarMap.get(c.date) : undefined;
            return (
              <div key={`${c.date || 'e'}-${i}`} className="bg-white min-h-[88px] p-2">
                {c.day && <>
                  <div className="font-semibold text-slate-700">{c.day}</div>
                  {d ? (
                    <div className="mt-1 space-y-0.5 text-[11px]">
                      <div className="text-slate-700">{d.records} records</div>
                      <div className="text-slate-500">{d.employees} staff</div>
                      <div className="text-blue-600">{Math.round(d.total_work_minutes/60)}h</div>
                      {d.late_count > 0 && <div className="text-amber-600">{d.late_count} late</div>}
                    </div>
                  ) : <div className="mt-2 text-[11px] text-slate-300">No data</div>}
                </>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6 shadow-xs">
        <h3 className="text-sm font-semibold text-slate-900 mb-1">CSV/XLSX Import (Advanced)</h3>
        <p className="text-xs text-slate-500 mb-3">Upload CSV/XLSX, map columns, validate duplicates/conflicts, then import.</p>
        <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-xl p-6 cursor-pointer hover:bg-slate-50 transition">
          <Upload className="w-7 h-7 text-blue-600 mb-2" />
          <span className="text-sm font-semibold text-slate-800">Select CSV or Excel (.xlsx) for Import</span>
          <span className="text-xs text-slate-500 mt-1">Original file stored securely with import audit history</span>
          <input type="file" accept=".csv,.xlsx,.xls" onChange={handleUploadPreview} className="hidden" disabled={busy} />
        </label>

        {preview && (
          <div className="mt-6 space-y-5 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Step 2: Map Columns — {preview.filename}</h3>
                <p className="text-xs text-slate-500">{preview.totalRows} data rows detected</p>
              </div>
              <button
                type="button"
                onClick={handleValidate}
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Validate Rows
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {mappingFields.map((mf) => (
                <div key={mf.key}>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{mf.label}</label>
                  <select
                    value={mapping[mf.key] || ''}
                    onChange={(e) => setMapping({ ...mapping, [mf.key]: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                  >
                    <option value="">-- Not Mapped --</option>
                    {preview.headers.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            {/* Preview Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    {preview.headers.map((h) => <th key={h} className="px-3 py-2">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.previewRows.slice(0, 5).map((r, i) => (
                    <tr key={i}>
                      {preview.headers.map((h) => <td key={h} className="px-3 py-1.5">{r[h]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {validation && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap gap-4 text-xs font-medium">
                  <span className="text-emerald-700">Valid: {validation.validCount}</span>
                  <span className="text-amber-700">Warnings/Conflicts: {validation.warningCount}</span>
                  <span className="text-rose-700">Errors: {validation.errorCount}</span>
                </div>

                {validation.issues.length > 0 && (
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 bg-white rounded-lg border border-slate-200 p-2 text-xs">
                    {validation.issues.map((iss, idx) => (
                      <div key={idx} className="py-1 flex gap-2">
                        <StatusBadge status={iss.severity === 'error' ? 'rejected' : 'pending'} label={`Row ${iss.rowNumber}`} />
                        <span className="text-slate-700">{iss.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-slate-700">Conflict Protection:</span>
                    <select
                      value={conflictMode}
                      onChange={(e) => setConflictMode(e.target.value as 'skip' | 'update' | 'merge')}
                      className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="skip">Skip existing records (Safe)</option>
                      <option value="merge">Merge missing fields only</option>
                      <option value="update">Overwrite existing records</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Confirm & Import Records
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Import History */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">Import History</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">File</th>
                <th className="px-4 py-3">Imported By</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Rows (Imp/Upd/Skip/Err)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Download</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {imports.filter((imp)=>{const q=search.toLowerCase().trim(); return !q||[imp.original_filename,imp.status,imp.source].some(v=>String(v??"").toLowerCase().includes(q));}).map((imp) => (
                <tr key={String(imp.id)}>
                  <td className="px-4 py-3 font-medium">{String(imp.filename)}</td>
                  <td className="px-4 py-3">{String(imp.imported_by_name)}</td>
                  <td className="px-4 py-3">{formatDateTime(String(imp.created_at))}</td>
                  <td className="px-4 py-3">{String(imp.imported_rows)} / {String(imp.updated_rows)} / {String(imp.skipped_rows)} / {String(imp.error_rows)}</td>
                  <td className="px-4 py-3"><StatusBadge status={String(imp.status)} /></td>
                  <td className="px-4 py-3 text-right">
                    <a href={`/api/timesheets/${imp.id}/download`} className="inline-flex items-center gap-1 text-blue-600 hover:underline">
                      <Download className="w-3.5 h-3.5" /> Original
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
