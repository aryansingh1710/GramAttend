import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { MobileNav } from './MobileNav';
import { OfflineBanner } from './OfflineBanner';
import { StatusBadge } from '../ui/StatusBadge';
import { Button } from '../ui/Button';
import { BrandMark } from '../ui/BrandMark';
import { NAV_ITEMS } from '../../config/navigation';
import { useAuth } from '../../context/AuthContext';
import { syncAttendanceNow } from '../../services/attendanceSync';
import { normalizeRole, ROLES } from '../../auth/roles';

function roleTitle(role) {
  if (role === ROLES.SUPER_ADMIN) return 'Super Admin';
  if (normalizeRole(role) === 'SCHOOL_ADMIN') return 'School Admin';
  if (role === ROLES.PARENT) return 'Parent';
  if (role === ROLES.TEACHER) return 'Teacher';
  return 'Super Admin';
}

function initialsFor(user) {
  return (user?.name || user?.email || 'GA')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export function AppLayout({ role = 'TEACHER', isOffline = false }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [browserOnline, setBrowserOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine
  );
  const offline = isOffline || !browserOnline;
  const effectiveRole = user?.role || role;
  const activeNav = NAV_ITEMS.find((item) => item.path === pathname);
  const pageTitle = pathname === '/dashboard' && effectiveRole === ROLES.SUPER_ADMIN
    ? 'Super Admin Overview'
    : activeNav?.label || 'GramAttend';

  useEffect(() => {
    function trySync() {
      const isOnline = typeof navigator === 'undefined' || navigator.onLine;
      setBrowserOnline(isOnline);
      const pageVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
      if (isOnline && pageVisible && user?.role === ROLES.TEACHER && user?.id && user?.schoolId) {
        syncAttendanceNow(user).catch(() => {});
      }
    }

    window.addEventListener('online', trySync);
    window.addEventListener('focus', trySync);
    document.addEventListener('visibilitychange', trySync);
    trySync();
    return () => {
      window.removeEventListener('online', trySync);
      window.removeEventListener('focus', trySync);
      document.removeEventListener('visibilitychange', trySync);
    };
  }, [user?.id, user?.schoolId]);

  function handleLogout() {
    const logoutRequest = logout();
    navigate('/login', { replace: true });
    Promise.resolve(logoutRequest).catch(() => {});
  }

  return (
    <div className="min-h-screen bg-background text-on-surface md:flex">
      <Sidebar role={effectiveRole} user={user} onLogout={handleLogout} />

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-outline-variant bg-surface px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark size="sm" className="md:hidden" />
            <div className="min-w-0 text-sm">
              <span className="hidden text-on-surface-variant sm:inline">GramAttend</span>
              <span className="mx-2 hidden text-outline sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-semibold text-on-surface">{pageTitle}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-4">
            <StatusBadge status={offline ? 'offline' : 'online'} label={offline ? 'Offline' : 'Online'} />
            <div className="hidden items-center gap-2 border-l border-outline-variant pl-3 sm:flex">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-primary-container font-heading text-xs font-semibold text-primary">
                {initialsFor(user)}
              </span>
              <div className="hidden max-w-40 lg:block">
                <p className="truncate text-xs font-semibold text-on-surface">{user?.name || user?.email}</p>
                <p className="text-[11px] text-on-surface-variant">{roleTitle(effectiveRole)}</p>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={handleLogout} className="sm:hidden">
              Sign out
            </Button>
          </div>
        </header>

        <OfflineBanner isOffline={offline} />

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-24 md:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>

      <MobileNav role={effectiveRole} />
    </div>
  );
}
