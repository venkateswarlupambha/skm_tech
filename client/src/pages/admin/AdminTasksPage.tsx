import React, { useEffect, useState } from 'react';
import { Plus, Trash2, MessageSquare, CalendarDays } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { Department, EmployeeRow } from '../../types';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';
import { BulkTasksModal } from '../../components/BulkTasksModal';
import { useRefreshOnFocus } from '../../hooks/useRefreshOnFocus';

export function AdminTasksPage() {
  const [tasks, setTasks] = useState<Array<Record<string, unknown>>>([]);
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [commentTask, setCommentTask] = useState<Record<string, unknown> | null>(null);
  const [commentText, setCommentText] = useState('');

  const [form, setForm] = useState({
    title: '',
    description: '',
    priority: 'medium',
    dueDate: '',
    departmentId: '',
    assigneeIds: [] as number[],
  });
  const [attachment, setAttachment] = useState<File | null>(null);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      const [tRes, eRes, dRes] = await Promise.all([
        apiFetch<{ tasks: Array<Record<string, unknown>> }>(`/api/tasks?${qs.toString()}`),
        apiFetch<{ employees: EmployeeRow[] }>('/api/employees'),
        apiFetch<{ departments: Department[] }>('/api/admin/departments'),
      ]);
      setTasks(tRes.tasks);
      setEmployees(eRes.employees);
      setDepartments(dRes.departments);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  useRefreshOnFocus(() => load(true));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('priority', form.priority);
      if (form.dueDate) fd.append('dueDate', form.dueDate);
      if (form.departmentId) fd.append('departmentId', form.departmentId);
      fd.append('assigneeIds', JSON.stringify(form.assigneeIds));
      if (attachment) fd.append('attachment', attachment);

      await apiFetch('/api/tasks', { method: 'POST', body: fd });
      setCreateOpen(false);
      setForm({ title: '', description: '', priority: 'medium', dueDate: '', departmentId: '', assigneeIds: [] });
      setAttachment(null);
      setSuccess('Task created and assignees notified.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create task');
    }
  };

  const updateStatus = async (taskId: number, status: string) => {
    await apiFetch(`/api/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify({ status }) });
    await load();
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentTask || !commentText.trim()) return;
    await apiFetch(`/api/tasks/${commentTask.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ comment: commentText }),
    });
    setCommentText('');
    setCommentTask(null);
    await load();
  };

  return (
    <div>
      <PageHeader
        title="Task Management"
        subtitle="Create, assign, track deadlines, and collaborate on operational tasks"
        actions={
          <>
            <button type="button" onClick={() => setBulkOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold">
              <CalendarDays className="w-4 h-4" /> Bulk Tasks
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">
              <Plus className="w-4 h-4" /> Assign Task
            </button>
          </>
        }
      />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <AlertBanner type="success" message={success} onDismiss={() => setSuccess(null)} />

      <div className="mb-4 flex gap-2">
        {['all', 'to_do', 'in_progress', 'pending', 'completed', 'overdue', 'cancelled'].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize ${
              statusFilter === s ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'
            }`}
          >
            {s.replace('_', ' ')}
          </button>
        ))}
      </div>

      {loading ? <LoadingSpinner /> : tasks.length === 0 ? <EmptyState title="No tasks found" /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tasks.map((t) => {
            const assignees = (t.assignees as Array<{ full_name: string }>) || [];
            const comments = (t.comments as Array<{ id: number; author_name: string; comment: string }>) || [];
            return (
              <div key={String(t.id)} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-sm text-slate-900">{String(t.title)}</h3>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Due: {String(t.due_date || 'No deadline')} • Assignees: {assignees.map((a) => a.full_name).join(', ') || 'Unassigned'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={String(t.priority)} />
                    <StatusBadge status={String(t.status)} />
                  </div>
                </div>
                {t.description ? <p className="text-xs text-slate-600">{String(t.description)}</p> : null}
                {t.attachment_path ? (
                  <a href={`/api/tasks/attachment/task/${t.id}`} className="text-xs text-blue-600 hover:underline block">
                    Attachment: {String(t.attachment_name)}
                  </a>
                ) : null}

                {comments.length > 0 && (
                  <div className="bg-slate-50 rounded-lg p-2 space-y-1 text-xs">
                    {comments.slice(-2).map((c) => (
                      <div key={c.id}><strong>{c.author_name}:</strong> {c.comment}</div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <select
                    value={String(t.status)}
                    onChange={(e) => updateStatus(Number(t.id), e.target.value)}
                    className="px-2 py-1 border border-slate-300 rounded-md text-xs bg-white"
                  >
                    <option value="to_do">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="pending">Pending</option>
                    <option value="completed">Completed</option>
                    <option value="overdue">Overdue</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setCommentTask(t)} className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-blue-600">
                      <MessageSquare className="w-3.5 h-3.5" /> Comment ({comments.length})
                    </button>
                    <button type="button" onClick={async () => { await apiFetch(`/api/tasks/${t.id}`, { method: 'DELETE' }); await load(); }} className="text-slate-400 hover:text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Assign New Task">
        <form onSubmit={handleCreate} className="space-y-3">
          <input required placeholder="Task Title *" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <textarea rows={3} placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          </div>
          <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white">
            <option value="">Assign to individual employees below (or pick team/dept)</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select
            multiple
            size={4}
            value={form.assigneeIds.map(String)}
            onChange={(e) => setForm({ ...form, assigneeIds: Array.from(e.target.selectedOptions, (o) => Number(o.value)) })}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
          >
            {employees.map((e) => <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>)}
          </select>
          <div>
            <label className="block text-xs font-medium mb-1">Attachment (optional)</label>
            <input type="file" onChange={(e) => setAttachment(e.target.files?.[0] || null)} className="text-xs" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Assign Task</button>
          </div>
        </form>
      </Modal>

      <BulkTasksModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        employees={employees}
        onCreated={async (message) => {
          setSuccess(message);
          await load();
        }}
      />

      <Modal open={Boolean(commentTask)} onClose={() => setCommentTask(null)} title="Add Task Comment">
        <form onSubmit={addComment} className="space-y-3">
          <textarea required rows={3} placeholder="Write a comment..." value={commentText} onChange={(e) => setCommentText(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCommentTask(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Post Comment</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
