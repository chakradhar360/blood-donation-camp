import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  const isStaff = user && (user.role === 'organiser' || user.role === 'volunteer');

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <NavLink to="/" className="brand">
          <span className="brand-drop">+</span>
          <span>Blood Camp Organiser</span>
        </NavLink>

        <nav className="nav-links">
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            Browse Camps
          </NavLink>
          {user && (
            <NavLink to="/bookings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              My Bookings
            </NavLink>
          )}
          {isStaff && (
            <NavLink to="/desk" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              Live Camp Desk
            </NavLink>
          )}
          {user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span className="small muted">
                {user.name} <strong>({user.role})</strong>
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout}>
                Sign out
              </button>
            </div>
          ) : (
            <NavLink to="/auth" className="btn btn-primary btn-sm">
              Sign in / Register
            </NavLink>
          )}
        </nav>
      </div>
    </header>
  );
}
