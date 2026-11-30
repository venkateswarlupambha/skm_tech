import React, { useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { AlertBanner, EmptyState, LoadingSpinner, Modal, PageHeader, StatusBadge } from '../../components/UI';
import { useRefreshOnFocus } from '../../hooks/useRefreshOnFocus';

export function EmployeeTasksPage() {
  const [tasks, setTasks] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [commentTask, setCommentTask] = useState<Record<string, unknown> | null>(null);
  const [comment, setComment] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiFetch<{ tasks: Array<Record<string, unknown>> }>('/api/tasks/me');
      setTasks(res.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useRefreshOnFocus(() => load(true));

  const updateStatus = async (taskId: number, status: string) => {
    await apiFetch(`/api/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify({ status }) });
    await load();
  };

  const addComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentTask || !comment.trim()) return;
    const fd = new FormData();
    fd.append('comment', comment);
    if (file) fd.append('attachment', file);
    await apiFetch(`/api/tasks/${commentTask.id}/comments`, { method: 'POST', body: fd });
    setComment('');
    setFile(null);
    setCommentTask(null);
    await load();
  };

  return (
    <div>
      <PageHeader title="My Tasks" subtitle="View assigned tasks, update progress, and upload task files" />
      <AlertBanner type="error" message={error} onDismiss={() => setError(null)} />
      <div className="mb-4"><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Search tasks..." className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-72" /></div>
      {loading ? <LoadingSpinner /> : tasks.length === 0 ? <EmptyState title="No tasks assigned to you" /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tasks.map((t) => {
            const comments = (t.comments as Array<{ id: number; author_name: string; comment: string; attachment_path?: string; attachment_name?: string }>) || [];
            return (
              <div key={String(t.id)} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2.5">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <h3 className="font-semibold text-sm text-slate-900">{String(t.title)}</h3>
                    <div className="text-xs text-slate-500">Due: {String(t.due_date || 'No deadline')}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <StatusBadge status={String(t.priority)} />
                    <StatusBadge status={String(t.status)} />
                  </div>
                </div>
                {t.description ? <p className="text-xs text-slate-600">{String(t.description)}</p> : null}
                {t.attachment_path ? <a href={`/api/tasks/attachment/task/${t.id}`} className="text-xs text-blue-600 hover:underline block">Attachment: {String(t.attachment_name)}</a> : null}
                {comments.length > 0 && (
                  <div className="bg-slate-50 rounded-lg p-2 space-y-1 text-xs">
                    {comments.map((c) => (
                      <div key={c.id}>
                        <strong>{c.author_name}:</strong> {c.comment}
                        {c.attachment_path && <a href={`/api/tasks/attachment/comment/${c.id}`} className="ml-2 text-blue-600 underline">{c.attachment_name}</a>}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                  <select value={String(t.status)} onChange={(e) => updateStatus(Number(t.id), e.target.value)} className="px-2.5 py-1 border border-slate-300 rounded-md text-xs bg-white">
                    <option value="to_do">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="pending">Pending</option>
                    <option value="completed">Completed</option>
                  </select>
                  <button type="button" onClick={() => setCommentTask(t)} className="inline-flex items-center gap-1 text-xs text-blue-600 font-medium">
                    <MessageSquare className="w-3.5 h-3.5" /> Comment / Attach
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={Boolean(commentTask)} onClose={() => setCommentTask(null)} title="Add Comment / Upload File">
        <form onSubmit={addComment} className="space-y-3">
          <textarea required rows={3} placeholder="Comment..." value={comment} onChange={(e) => setComment(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" />
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCommentTask(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold">Submit</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
