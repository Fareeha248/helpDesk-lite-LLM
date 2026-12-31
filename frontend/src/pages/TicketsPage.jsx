import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../api';
import { useAuth } from '../context/AuthContext';

export default function TicketsPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();

  const [tickets, setTickets] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters (supports deep links from Dashboard like ?overdue=true or ?assigned=unassigned)
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');
  const [assigned, setAssigned] = useState(searchParams.get('assigned') || '');
  const [overdue, setOverdue] = useState(searchParams.get('overdue') === 'true');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let ignore = false;

    async function fetchTickets() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        params.set('page', page);
        params.set('limit', 10);
        if (search) params.set('search', search);
        if (status) params.set('status', status);
        if (priority) params.set('priority', priority);
        if (category) params.set('category', category);
        if (overdue) params.set('overdue', 'true');
        if (assigned) params.set('assigned', assigned);

        const data = await apiRequest(`/tickets?${params.toString()}`);
        if (!ignore) {
          setTickets(data.tickets);
          setPagination(data.pagination);
        }
      } catch (err) {
        if (!ignore) setError(err.message);
      } finally {
        if (!ignore) setLoading(false);
      }
    }

    fetchTickets();
    return () => {
      ignore = true;
    };
  }, [search, status, priority, category, overdue, assigned, page]);

  function resetFilters() {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setPriority('');
    setCategory('');
    setAssigned('');
    setOverdue(false);
    setPage(1);
  }

  return (
    <div className="container">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <h1 style={{ marginBottom: 0 }}>
          {user.role === 'requester' ? 'My Support Tickets' : 'All Support Tickets'}
        </h1>
        <Link to="/tickets/new" className="btn">+ New Ticket</Link>
      </div>

      {/* Filters */}
      <div className="card">
        <div className="filters-bar">
          <input
            type="text"
            placeholder="Search title or description..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />

          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Statuses</option>
            <option value="Open">Open</option>
            <option value="In Progress">In Progress</option>
            <option value="Waiting on Requester">Waiting on Requester</option>
            <option value="Resolved">Resolved</option>
            <option value="Closed">Closed</option>
          </select>

          <select value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}>
            <option value="">All Priorities</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">All Categories</option>
            <option value="Technical">Technical</option>
            <option value="Billing">Billing</option>
            <option value="Account">Account</option>
            <option value="General">General</option>
          </select>

          <button type="button" className="btn btn-secondary" onClick={resetFilters}>
            Reset
          </button>
        </div>

        <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'center', flexWrap: 'wrap', fontSize: '0.9rem' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', margin: 0, cursor: 'pointer' }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={overdue}
              onChange={(e) => { setOverdue(e.target.checked); setPage(1); }}
            />
            Overdue Only
          </label>

          {user.role === 'admin' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span>Handler:</span>
              <select
                style={{ width: 'auto', padding: '0.3rem 0.5rem' }}
                value={assigned}
                onChange={(e) => { setAssigned(e.target.value); setPage(1); }}
              >
                <option value="">Anyone</option>
                <option value="unassigned">Unassigned (Needs Admin)</option>
                <option value="llm">LLM Support Agent</option>
                <option value="me">Assigned to Me</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Tickets List */}
      <div className="card" style={{ padding: 0 }}>
        {error && <div className="alert alert-error" style={{ margin: '1rem' }}>{error}</div>}

        {loading ? (
          <div className="state-box">Loading tickets...</div>
        ) : tickets.length === 0 ? (
          <div className="state-box">No tickets found matching your filters.</div>
        ) : (
          <div>
            {tickets.map((t) => (
              <div key={t.id} className="ticket-row">
                <div>
                  <Link to={`/tickets/${t.id}`} style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                    #{t.id} — {t.title}
                  </Link>
                  <div className="ticket-meta">
                    <span className="badge badge-status">{t.status}</span>
                    <span className={`badge badge-${t.priority.toLowerCase()}`}>{t.priority}</span>
                    <span>{t.category}</span>
                    {t.is_overdue && <span className="badge badge-overdue">OVERDUE</span>}
                    {!t.assignee_id && t.status === 'Open' && (
                      <span className="badge badge-internal">Needs Admin</span>
                    )}
                    {t.assignee_role === 'agent' && (
                      <span className="badge badge-llm">LLM Agent</span>
                    )}
                    <span>• Requester: {t.requester_name}</span>
                    <span>• Assignee: {t.assignee_name || 'Unassigned'}</span>
                  </div>
                </div>

                <div style={{ fontSize: '0.82rem', color: 'var(--muted)', whiteSpace: 'nowrap' }}>
                  Due: {new Date(t.due_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pagination */}
      {!loading && pagination.total > 0 && (
        <div className="pagination">
          <span style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
            Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total tickets)
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              className="btn btn-secondary btn-sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <button
              className="btn btn-secondary btn-sm"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}