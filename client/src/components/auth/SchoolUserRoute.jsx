import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const SCHOOL_ROLES = ['ADMIN', 'TEACHER'];

export function SchoolUserRoute({ children }) {
  const { user } = useAuth();

  if (!SCHOOL_ROLES.includes(user?.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children || <Outlet />;
}
