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
import { ParentRoute } from './components/auth/ParentRoute';
import { SuperAdminRoute } from './components/auth/SuperAdminRoute';
import { ParentManagementPage } from './pages/ParentManagementPage';
import { SchoolApprovalPage } from './pages/SchoolApprovalPage';
import { ParentDashboard } from './pages/ParentDashboard';
import { TeacherRoute } from './components/auth/TeacherRoute';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { SchoolRegistrationPage } from './pages/SchoolRegistrationPage';
import { ApplicationStatusPage } from './pages/ApplicationStatusPage';
import { ActivateAccountPage } from './pages/ActivateAccountPage';
import { ApplicantEmailVerificationPage } from './pages/ApplicantEmailVerificationPage';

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
        <Route path="/register-school" element={<SchoolRegistrationPage />} />
        <Route path="/application-status" element={<ApplicationStatusPage />} />
        <Route path="/applicant-verify" element={<ApplicantEmailVerificationPage />} />
        <Route path="/activate" element={<ActivateAccountPage />} />
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/change-password" element={<ChangePasswordPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route element={<ParentRoute />}><Route path="/my-children" element={<ParentDashboard />} /></Route>
            <Route element={<AdminRoute />}><Route path="/parents" element={<ParentManagementPage />} /></Route>
            <Route element={<SuperAdminRoute />}><Route path="/school-approvals" element={<SchoolApprovalPage />} /></Route>
            <Route element={<SchoolUserRoute />}>
              <Route path="/history" element={<AttendanceHistoryPage />} />
              <Route path="/reports" element={<ReportsPage />} />
            </Route>
            <Route element={<TeacherRoute />}>
              <Route path="/attendance" element={<MarkAttendancePage />} />
              <Route path="/sync" element={<OfflineSyncCenterPage />} />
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
