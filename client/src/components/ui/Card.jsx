export function Card({ title, subtitle, action, children, className = '' }) {
  return (
    <section
      className={`rounded-xl border border-outline-variant bg-surface p-4 shadow-sm md:p-6 ${className}`}
    >
      {(title || subtitle || action) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && (
              <h2 className="font-heading text-base font-semibold text-on-surface">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-1 font-sans text-sm text-on-surface-variant">
                {subtitle}
              </p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
