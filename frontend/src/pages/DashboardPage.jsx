import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api';
import { useAuth } from '../context/AuthContext';

export default function DashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/dashboard')
      .then((data) => setStats(data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="container state-box">Loading dashboard...</div>;
  if (error) return <div className="container"><div className="alert alert-error">{error}</div></div>;

  const { openByPriority, overdueCount, avgResolutionHours, openTotal, resolvedTotal, unassignedOpen, scope } = stats;

  return (
    <div className="container">
      <h1>
        Dashboard{' '}
        <span style={{ fontSize: '0.9rem', fontWeight: 400, color: 'var(--muted)' }}>
          ({scope === 'personal' ? 'Your Tickets' : 'All Tickets'})
        </span>
      </h1>

      <div className="grid-4" style={{ marginBottom: '1rem' }}>
        <div className="card">
          <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Open / Active Tickets</div>
          <div className="stat-value">{openTotal}</div>
        </div>

        <Link to="/tickets?overdue=true" className="card" style={{ display: 'block', color: 'inherit' }}>
          <div style={{ fontSize: '0.85rem', color: 'var(--danger)', fontWeight: 600 }}>
            Overdue Tickets (View)
          </div>
          <div className="stat-value" style={{ color: overdueCount > 0 ? 'var(--danger)' : 'inherit' }}>
            {overdueCount}
          </div>
        </Link>

        <div className="card">
          <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Avg Resolution Time</div>
          <div className="stat-value">{avgResolutionHours} hrs</div>
        </div>

        {user.role === 'admin' ? (
          <Link to="/tickets?assigned=unassigned&status=Open" className="card" style={{ display: 'block', color: 'inherit' }}>
            <div style={{ fontSize: '0.85rem', color: 'var(--warning)', fontWeight: 600 }}>
              Needs Admin (Unassigned)
            </div>
            <div className="stat-value">{unassignedOpen}</div>
          </Link>
        ) : (
          <div className="card">
            <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Resolved / Closed</div>
            <div className="stat-value">{resolvedTotal}</div>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Open Tickets by Priority</h2>
        {['High', 'Medium', 'Low'].map((level) => {
          const count = openByPriority[level] || 0;
          const percent = openTotal > 0 ? Math.round((count / openTotal) * 100) : 0;
          return (
            <div key={level} style={{ marginBottom: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem', fontSize: '0.9rem' }}>
                <span><strong>{level}</strong></span>
                <span>{count} ({percent}%)</span>
              </div>
              <div style={{ height: '10px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${percent}%`,
                    height: '100%',
                    background: level === 'High' ? '#dc2626' : level === 'Medium' ? '#d97706' : '#0284c7',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}