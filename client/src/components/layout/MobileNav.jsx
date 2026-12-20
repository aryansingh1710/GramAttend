import { NavLink } from 'react-router-dom';
import { NAV_ITEMS } from '../../config/navigation';
import { hasRole } from '../../auth/roles';

export function MobileNav({ role = 'TEACHER' }) {
  const mobileItems = NAV_ITEMS.filter(
    (item) => hasRole(role, ...item.roles) && item.showInMobileBar
  );

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-outline-variant bg-surface md:hidden"
    >
      <div
        className="grid"
        style={{
          gridTemplateColumns: `repeat(${Math.max(mobileItems.length, 1)}, minmax(0, 1fr))`,
        }}
      >
        {mobileItems.map((item) => (
          <NavLink
            key={item.id}
            to={item.path}
            className={({ isActive }) =>
              `relative flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] transition-colors ${
                isActive
                  ? 'font-semibold text-primary'
                  : 'font-medium text-on-surface-variant hover:text-on-surface'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{item.icon}</span>
                <span className="truncate">{item.shortLabel}</span>
                <span aria-hidden="true" className={`absolute bottom-0 h-0.5 w-8 rounded-full ${isActive ? 'bg-primary' : 'bg-transparent'}`} />
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
