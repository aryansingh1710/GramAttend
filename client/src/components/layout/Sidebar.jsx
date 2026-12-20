import { NavLink } from 'react-router-dom';
import { NAV_ITEMS } from '../../config/navigation';
import { Button } from '../ui/Button';
import { BrandMark } from '../ui/BrandMark';
import { hasRole, normalizeRole } from '../../auth/roles';

function roleTitle(role) {
  if (role === 'SUPER_ADMIN') return 'Super Admin';
  if (normalizeRole(role) === 'SCHOOL_ADMIN') return 'School Admin';
  if (role === 'PARENT') return 'Parent';
  if (role === 'TEACHER') return 'Teacher';
  return 'Super Admin';
}

export function Sidebar({ role = 'TEACHER', user, onLogout }) {
  const visibleItems = NAV_ITEMS.filter((item) => hasRole(role, ...item.roles));
  const groups = visibleItems.reduce((result, item) => {
    const group = role === 'SUPER_ADMIN' && item.id === 'dashboard'
      ? 'Platform'
      : item.group;
    (result[group] ||= []).push(item);
    return result;
  }, {});
  const initials = (user?.name || user?.email || role)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

  return (
    <aside
      aria-label="Primary Navigation"
      className="hidden w-64 shrink-0 flex-col border-r border-outline-variant bg-surface md:flex md:sticky md:top-0 md:h-screen"
    >
      <div className="flex items-center gap-3 border-b border-outline-variant px-5 py-5">
        <BrandMark />
        <div className="min-w-0">
          <h1 className="font-heading text-lg font-semibold tracking-tight text-on-surface">GramAttend</h1>
          <p className="mt-0.5 font-sans text-xs text-on-surface-variant">Attendance platform</p>
        </div>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto p-3" aria-label="Main navigation">
        {Object.entries(groups).map(([group, items]) => (
          <section key={group}>
            <h2 className="mb-2 px-3 font-sans text-[11px] font-semibold uppercase tracking-[0.08em] text-on-surface-variant">
              {group}
            </h2>
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.id}>
                  <NavLink
                    to={item.path}
                    className={({ isActive }) =>
                      `group flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                        isActive
                          ? 'bg-primary-container font-semibold text-on-primary-container'
                          : 'font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className={`material-symbols-outlined text-[20px] ${isActive ? 'text-primary' : ''}`} aria-hidden="true">
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>

      <div className="space-y-3 border-t border-outline-variant p-4">
        {user && (
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-container font-heading text-xs font-semibold text-primary">
              {initials || 'GA'}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-on-surface">{user.name || user.email}</p>
              <p className="text-xs text-on-surface-variant">{roleTitle(role)}</p>
            </div>
          </div>
        )}
        <Button variant="secondary" size="sm" className="w-full" onClick={onLogout}>
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
          Sign out
        </Button>
      </div>
    </aside>
  );
}
