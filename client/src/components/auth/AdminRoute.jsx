import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { hasRole, ROLES } from '../../auth/roles';

export function AdminRoute({ children }) {
  const { user } = useAuth();

  if (!hasRole(user?.role, ROLES.SCHOOL_ADMIN)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children || <Outlet />;
}
