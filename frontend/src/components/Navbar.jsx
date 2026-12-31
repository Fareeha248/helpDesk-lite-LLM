import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  if (!user) return null;

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <nav className="navbar">
      <div className="nav-inner">
        <div className="nav-links">
          <span className="nav-brand">HelpDesk Lite</span>
          <NavLink to="/tickets">Tickets</NavLink>
          <NavLink to="/dashboard">Dashboard</NavLink>
          <NavLink to="/tickets/new">+ New Ticket</NavLink>
        </div>

        <div className="nav-user">
          <span>
            <strong>{user.name}</strong> ({user.role})
          </span>
          <button onClick={handleLogout} className="btn btn-secondary btn-sm">
            Logout
          </button>
        </div>
      </div>
    </nav>
  );
}