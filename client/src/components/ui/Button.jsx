const VARIANT_CLASSES = {
  primary: 'bg-primary text-on-primary shadow-sm hover:bg-primary/90 focus-visible:ring-primary',
  secondary:
    'bg-surface text-on-surface border border-outline shadow-sm hover:bg-surface-container-low focus-visible:ring-on-surface',
  danger: 'bg-error text-white shadow-sm hover:bg-error/90 focus-visible:ring-error',
  ghost: 'bg-transparent text-on-surface hover:bg-on-surface/5 focus-visible:ring-on-surface',
};

const SIZE_CLASSES = {
  sm: 'min-h-[36px] px-3 py-1.5 text-sm',
  md: 'min-h-[44px] px-4 py-2 text-sm',
  lg: 'min-h-[52px] px-5 py-3 text-base',
};

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  type = 'button',
  disabled = false,
  className = '',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-sans font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
