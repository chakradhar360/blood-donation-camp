import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import HomePage from './pages/HomePage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import BookingsPage from './pages/BookingsPage.jsx';
import PassPage from './pages/PassPage.jsx';
import DeskDashboardPage from './pages/DeskDashboardPage.jsx';
import LiveDeskPage from './pages/LiveDeskPage.jsx';

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="container"><p className="muted">Loading...</p></div>;
  if (!user) return <Navigate to="/auth" replace />;
  return children;
}

function RequireStaff({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="container"><p className="muted">Loading...</p></div>;
  if (!user) return <Navigate to="/auth" replace />;
  if (user.role !== 'organiser' && user.role !== 'volunteer') {
    return <Navigate to="/" replace />;
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Navbar />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route
            path="/bookings"
            element={
              <RequireAuth>
                <BookingsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/pass/:id"
            element={
              <RequireAuth>
                <PassPage />
              </RequireAuth>
            }
          />
          <Route
            path="/desk"
            element={
              <RequireStaff>
                <DeskDashboardPage />
              </RequireStaff>
            }
          />
          <Route
            path="/desk/:campId"
            element={
              <RequireStaff>
                <LiveDeskPage />
              </RequireStaff>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
