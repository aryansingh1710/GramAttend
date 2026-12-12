import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { useAuth } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { MarkAttendancePage } from './pages/MarkAttendancePage';
import { AttendanceHistoryPage } from './pages/AttendanceHistoryPage';
import { OfflineSyncCenterPage } from './pages/OfflineSyncCenterPage';
import { ReportsPage } from './pages/ReportsPage';
import { StudentManagementPage } from './pages/StudentManagementPage';
import { SettingsPage } from './pages/SettingsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ClassManagementPage } from './pages/ClassManagementPage';
import { TeacherManagementPage } from './pages/TeacherManagementPage';
import { AdminRoute } from './components/auth/AdminRoute';
import { SchoolUserRoute } from './components/auth/SchoolUserRoute';

function PublicLoginRoute() {
  const { loading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen bg-background text-on-surface flex items-center justify-center p-4"
      >
        <p className="font-sans text-sm font-medium">Loading session...</p>
      </div>
    );
  }

  if (isAuthenticated) {
    const target = location.state?.from?.pathname;
    const safeTarget =
      typeof target === 'string' && target.startsWith('/') && !target.startsWith('//')
        ? target
        : '/dashboard';
    return <Navigate to={safeTarget} replace />;
  }

  return <LoginPage />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<PublicLoginRoute />} />
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route element={<SchoolUserRoute />}>
              <Route path="/attendance" element={<MarkAttendancePage />} />
              <Route path="/history" element={<AttendanceHistoryPage />} />
              <Route path="/sync" element={<OfflineSyncCenterPage />} />
              <Route path="/reports" element={<ReportsPage />} />
            </Route>
            <Route element={<AdminRoute />}>
              <Route path="/students" element={<StudentManagementPage />} />
            </Route>
            <Route element={<AdminRoute />}>
              <Route path="/classes" element={<ClassManagementPage />} />
            </Route>
            <Route element={<AdminRoute />}>
              <Route path="/teachers" element={<TeacherManagementPage />} />
            </Route>
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
