import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../api';
import { useAuth } from '../context/AuthContext';

// Matches valid human transitions enforced in backend/src/routes/tickets.js
const HUMAN_TRANSITIONS = {
  Open: ['In Progress', 'Resolved'],
  'In Progress': ['Waiting on Requester', 'Resolved'],
  'Waiting on Requester': ['In Progress', 'Resolved'],
  Resolved: ['Closed', 'In Progress'],
  Closed: [],
};

export default function TicketDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();

  const [ticket, setTicket] = useState(null);
  const [comments, setComments] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');

  // Admin edit form
  const [editStatus, setEditStatus] = useState('');
  const [editPriority, setEditPriority] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [saving, setSaving] = useState(false);

  // Comment form
  const [commentBody, setCommentBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [postingComment, setPostingComment] = useState(false);

  const loadTicket = useCallback(async () => {
    setError('');
    try {
      const data = await apiRequest(`/tickets/${id}`);
      setTicket(data.ticket);
      setComments(data.comments);
      setHistory(data.history);
      setEditStatus(data.ticket.status);
      setEditPriority(data.ticket.priority);
      setEditCategory(data.ticket.category);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadTicket();
  }, [loadTicket]);

  async function handleTakeOver() {
    setActionError('');
    setActionMessage('');
    try {
      const data = await apiRequest(`/tickets/${id}/takeover`, { method: 'POST' });
      setActionMessage(data.message);
      await loadTicket();
    } catch (err) {
      setActionError(err.message);
      await loadTicket();
    }
  }

  async function handleRequesterStatus(nextStatus) {
    setActionError('');
    setActionMessage('');
    try {
      await apiRequest(`/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setActionMessage(`Ticket marked as ${nextStatus}.`);
      await loadTicket();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function handleSaveAdminUpdate(e) {
    e.preventDefault();
    setActionError('');
    setActionMessage('');
    setSaving(true);
    try {
      await apiRequest(`/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          priority: editPriority,
          category: editCategory,
        }),
      });
      setActionMessage('Ticket updated successfully.');
      await loadTicket();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleAcceptAi() {
    setActionError('');
    setActionMessage('');
    try {
      await apiRequest(`/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          category: ticket.ai_suggested_category,
          priority: ticket.ai_suggested_priority,
          ai_suggestion_status: 'accepted',
        }),
      });
      setActionMessage('AI suggestion accepted.');
      await loadTicket();
    } catch (err) {
      setActionError(err.message);
    }
  }

  async function handlePostComment(e) {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setActionError('');
    setActionMessage('');
    setPostingComment(true);
    try {
      await apiRequest(`/tickets/${id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          body: commentBody,
          is_internal: user.role === 'admin' ? isInternal : false,
        }),
      });
      setCommentBody('');
      setIsInternal(false);
      await loadTicket();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setPostingComment(false);
    }
  }

  if (loading) return <div className="container state-box">Loading ticket details...</div>;
  if (error) {
    return (
      <div className="container">
        <div className="alert alert-error">{error}</div>
        <Link to="/tickets" className="btn btn-secondary">Back to Tickets</Link>
      </div>
    );
  }

  const isAdmin = user.role === 'admin';
  const isRequester = user.role === 'requester';
  const canTakeOver =
    isAdmin && ticket.status !== 'Closed' && !(ticket.assignee_id === user.id && ticket.llm_stopped);
  const nextStatuses = [ticket.status, ...(HUMAN_TRANSITIONS[ticket.status] || [])];

  return (
    <div className="container">
      <div style={{ marginBottom: '0.75rem' }}>
        <Link to="/tickets">← Back to Tickets</Link>
      </div>

      {actionMessage && <div className="alert alert-success">{actionMessage}</div>}
      {actionError && <div className="alert alert-error">{actionError}</div>}

      <div className="grid-2">
        {/* Left Column: Ticket Info + Comments */}
        <div>
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
              <h1 style={{ marginBottom: '0.25rem' }}>#{ticket.id} — {ticket.title}</h1>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {canTakeOver && (
                  <button onClick={handleTakeOver} className="btn btn-warning">
                    Take Over Ticket
                  </button>
                )}

                {isRequester && ['Open', 'In Progress', 'Waiting on Requester'].includes(ticket.status) && (
                  <button
                    onClick={() => handleRequesterStatus('Resolved')}
                    className="btn btn-success"
                  >
                    Mark as Resolved
                  </button>
                )}

                {isRequester && ticket.status === 'Resolved' && (
                  <button
                    onClick={() => handleRequesterStatus('In Progress')}
                    className="btn btn-secondary"
                  >
                    Reopen Ticket
                  </button>
                )}
              </div>
            </div>

            <div className="ticket-meta" style={{ marginBottom: '1rem' }}>
              <span className="badge badge-status">{ticket.status}</span>
              <span className={`badge badge-${ticket.priority.toLowerCase()}`}>{ticket.priority}</span>
              <span>Category: <strong>{ticket.category}</strong></span>
              {ticket.is_overdue && <span className="badge badge-overdue">OVERDUE</span>}
              <span className="badge badge-llm">
                {ticket.llm_stopped ? 'LLM Stopped (Human Handling)' : 'LLM Agent Active'}
              </span>
            </div>

            <p style={{ whiteSpace: 'pre-wrap', marginBottom: '1rem' }}>{ticket.description}</p>

            <div style={{ fontSize: '0.85rem', color: 'var(--muted)', borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
              <div>Requester: <strong>{ticket.requester_name}</strong> ({ticket.requester_email})</div>
              <div>Assignee: <strong>{ticket.assignee_name || 'Unassigned (Waiting for Admin)'}</strong></div>
              <div>Created: {new Date(ticket.created_at).toLocaleString()}</div>
              <div>
                Response Deadline: <strong>{new Date(ticket.due_at).toLocaleString()}</strong>
                {ticket.is_overdue && <span style={{ color: 'var(--danger)', fontWeight: 700 }}> (Expired!)</span>}
              </div>
            </div>
          </div>

          {/* Comments */}
          <div className="card">
            <h2>Conversation ({comments.length})</h2>

            {comments.length === 0 ? (
              <p style={{ color: 'var(--muted)', marginBottom: '1rem' }}>No comments yet.</p>
            ) : (
              comments.map((c) => (
                <div
                  key={c.id}
                  className={`comment-item ${
                    c.is_internal ? 'comment-internal' : c.author_role === 'agent' ? 'comment-llm' : ''
                  }`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.35rem', fontSize: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <span>
                      <strong>{c.author_name}</strong> ({c.author_role === 'agent' ? 'LLM Agent' : c.author_role}){' '}
                      {c.is_internal && <span className="badge badge-internal">Internal Note</span>}
                    </span>
                    <span style={{ color: 'var(--muted)' }}>
                      {new Date(c.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{c.body}</p>
                </div>
              ))
            )}

            {ticket.status === 'Closed' ? (
              <div className="alert alert-info" style={{ marginBottom: 0 }}>
                This ticket is Closed and cannot receive new comments.
              </div>
            ) : (
              <form onSubmit={handlePostComment} style={{ marginTop: '1rem' }}>
                <div className="form-group">
                  <label>Add {isAdmin && isInternal ? 'Internal Note' : 'Reply'}</label>
                  <textarea
                    rows={3}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Write your message..."
                    required
                  />
                </div>

                {isAdmin && (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.75rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto' }}
                      checked={isInternal}
                      onChange={(e) => setIsInternal(e.target.checked)}
                    />
                    Internal note (hidden from requester & LLM)
                  </label>
                )}

                <div>
                  <button type="submit" className="btn" disabled={postingComment}>
                    {postingComment
                      ? !ticket.llm_stopped && isRequester
                        ? 'Sending & waiting for LLM...'
                        : 'Posting...'
                      : 'Post Comment'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Right Column: AI Info, Admin Controls, History */}
        <div>
          <div className="card">
            <h2>LLM Classification</h2>
            {ticket.ai_suggested_category ? (
              <div>
                <p style={{ fontSize: '0.9rem', marginBottom: '0.4rem' }}>
                  LLM Suggested: <strong>{ticket.ai_suggested_category}</strong> /{' '}
                  <strong>{ticket.ai_suggested_priority}</strong>
                </p>
                <p style={{ fontSize: '0.85rem', color: 'var(--muted)', marginBottom: '0.75rem' }}>
                  Suggestion Status: <strong style={{ textTransform: 'capitalize' }}>{ticket.ai_suggestion_status}</strong>
                </p>
                {isAdmin && ticket.ai_suggestion_status === 'pending' && (
                  <button onClick={handleAcceptAi} className="btn btn-secondary btn-sm">
                    Accept AI Suggestion
                  </button>
                )}
              </div>
            ) : (
              <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                AI suggestion unavailable for this ticket.
              </p>
            )}
          </div>

          {isAdmin && (
            <div className="card">
              <h2>Admin Controls</h2>
              <form onSubmit={handleSaveAdminUpdate}>
                <div className="form-group">
                  <label>Status</label>
                  <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                    {nextStatuses.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Priority</label>
                  <select value={editPriority} onChange={(e) => setEditPriority(e.target.value)}>
                    <option value="Low">Low (48h SLA)</option>
                    <option value="Medium">Medium (24h SLA)</option>
                    <option value="High">High (4h SLA)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Category</label>
                  <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)}>
                    <option value="Technical">Technical</option>
                    <option value="Billing">Billing</option>
                    <option value="Account">Account</option>
                    <option value="General">General</option>
                  </select>
                </div>

                <button type="submit" className="btn" style={{ width: '100%' }} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </form>
            </div>
          )}

          <div className="card">
            <h2>History ({history.length})</h2>
            {history.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>No changes recorded yet.</p>
            ) : (
              history.map((h) => (
                <div key={h.id} className="history-item">
                  <div>
                    <strong>{h.changed_by_name}</strong> changed <strong>{h.field_name}</strong>{' '}
                    from <em>{h.old_value || 'none'}</em> to <em>{h.new_value}</em>
                  </div>
                  <div style={{ fontSize: '0.78rem' }}>
                    {new Date(h.created_at).toLocaleString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}