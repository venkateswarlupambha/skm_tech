import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../api/client';
import { EmployeeRow } from '../types';
import { AlertBanner, Modal } from './UI';

interface BulkTaskRow {
  title: string;
  description: string;
  priority: string;
  dueDate: string;
}

const emptyRow = (): BulkTaskRow => ({ title: '', description: '', priority: 'medium', dueDate: '' });

function lastDayOfMonth(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return '';
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
}

export function BulkTasksModal({
  open,
  onClose,
  employees,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  employees: EmployeeRow[];
  onCreated: (message: string) => void;
}) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [assigneeIds, setAssigneeIds] = useState<number[]>([]);
  const [rows, setRows] = useState<BulkTaskRow[]>([emptyRow()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateRow = (index: number, patch: Partial<BulkTaskRow>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!month || assigneeIds.length === 0 || rows.some((row) => !row.title.trim())) {
      setError('Choose a month, select at least one employee, and enter a title for every task row.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<{ createdCount: number }>('/api/tasks/bulk', {
        method: 'POST',
        body: JSON.stringify({
          month,
          assigneeIds,
          tasks: rows.map((row) => ({ ...row, dueDate: row.dueDate || null })),
        }),
      });
      setRows([emptyRow()]);
      setAssigneeIds([]);
      onClose();
      onCreated(`${result.createdCount} task${result.createdCount === 1 ? '' : 's'} created for ${assigneeIds.length} employee${assigneeIds.length === 1 ? '' : 's'} in ${month}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create bulk tasks');
    } finally {
      setBusy(false);
    }
  };

  const inputClass = 'w-full px-2.5 py-2 border border-slate-300 rounded-lg text-sm';

  return (
    <Modal open={open} onClose={onClose} title="Bulk Tasks — Monthly Planner" maxWidth="max-w-5xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs font-semibold text-slate-600">
            Month
            <input
              type="month"
              required
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setRows((current) => current.map((row) => ({ ...row, dueDate: '' })));
              }}
              className={`mt-1 ${inputClass} bg-white`}
            />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Employees (every task is assigned to all selected employees)
            <select
              multiple
              size={4}
              required
              value={assigneeIds.map(String)}
              onChange={(e) => setAssigneeIds(Array.from(e.target.selectedOptions, (option) => Number(option.value)))}
              className={`mt-1 ${inputClass} bg-white`}
            >
              {employees.filter((employee) => employee.employment_status === 'active').map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.full_name} ({employee.employee_code})
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
              Tasks for {month || '—'} ({rows.length})
            </div>
            <button
              type="button"
              onClick={() => setRows((current) => [...current, emptyRow()])}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-3.5 h-3.5" /> Add Row
            </button>
          </div>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>
                  <th className="text-left px-2 py-2 w-1/4">Task title *</th>
                  <th className="text-left px-2 py-2 w-1/3">Description</th>
                  <th className="text-left px-2 py-2">Priority</th>
                  <th className="text-left px-2 py-2">Due date</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index} className="border-t border-slate-100 align-top">
                    <td className="p-2">
                      <input
                        required
                        placeholder="Task title"
                        value={row.title}
                        onChange={(e) => updateRow(index, { title: e.target.value })}
                        className={inputClass}
                      />
                    </td>
                    <td className="p-2">
                      <input
                        placeholder="Description"
                        value={row.description}
                        onChange={(e) => updateRow(index, { description: e.target.value })}
                        className={inputClass}
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={row.priority}
                        onChange={(e) => updateRow(index, { priority: e.target.value })}
                        className={`${inputClass} bg-white`}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="date"
                        min={month ? `${month}-01` : undefined}
                        max={lastDayOfMonth(month) || undefined}
                        value={row.dueDate}
                        onChange={(e) => updateRow(index, { dueDate: e.target.value })}
                        className={inputClass}
                      />
                    </td>
                    <td className="p-2">
                      <button
                        type="button"
                        disabled={rows.length === 1}
                        onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-40"
                        aria-label={`Remove row ${index + 1}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Due dates must fall within the selected month. Leave blank to use the last day of the month.
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold disabled:opacity-60"
          >
            {busy ? 'Creating...' : `Create ${rows.length} Task${rows.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
