import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { hasRole, ROLES } from '../../auth/roles';

export function TeacherRoute({ children }) {
  const { user } = useAuth();
  if (!hasRole(user?.role, ROLES.TEACHER)) return <Navigate to="/dashboard" replace />;
  return children || <Outlet />;
}
