import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../api';

export default function CreateTicketPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const data = await apiRequest('/tickets', {
        method: 'POST',
        body: JSON.stringify({ title, description }),
      });
      navigate(`/tickets/${data.ticket.id}`);
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <div className="container">
      <div className="card" style={{ maxWidth: '680px', margin: '0 auto' }}>
        <h1>Create Support Ticket</h1>
        <p style={{ color: 'var(--muted)', marginBottom: '1rem', fontSize: '0.9rem' }}>
          Describe your issue below. Our AI Support Agent will automatically classify it and reply—or hand it over to a human Admin if needed.
        </p>

        {error && <div className="alert alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., How do I export my ticket history?"
              required
              minLength={3}
            />
          </div>

          <div className="form-group">
            <label>Description</label>
            <textarea
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what happened, any error messages, and what you tried..."
              required
              minLength={5}
            />
          </div>

          <button type="submit" className="btn" disabled={submitting}>
            {submitting ? 'Submitting & waiting for LLM Agent...' : 'Submit Ticket'}
          </button>
        </form>
      </div>
    </div>
  );
}