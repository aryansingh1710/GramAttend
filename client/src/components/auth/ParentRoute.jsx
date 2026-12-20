import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { hasRole, ROLES } from '../../auth/roles';

export function ParentRoute({ children }) {
  const { user } = useAuth();
  if (!hasRole(user?.role, ROLES.PARENT)) return <Navigate to="/dashboard" replace />;
  return children || <Outlet />;
}
