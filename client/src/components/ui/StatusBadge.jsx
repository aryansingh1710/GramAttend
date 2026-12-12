const BADGE_STYLES = {
  online: {
    classes: 'bg-success-container text-on-success-container border-success/20',
    defaultLabel: 'Online',
  },
  synced: {
    classes: 'bg-success-container text-on-success-container border-success/20',
    defaultLabel: 'Synced',
  },
  present: {
    classes: 'bg-success-container text-on-success-container border-success/20',
    defaultLabel: 'Present',
  },
  offline: {
    classes: 'bg-warning-container text-on-warning-container border-warning/20',
    defaultLabel: 'Offline',
  },
  pending: {
    classes: 'bg-warning-container text-on-warning-container border-warning/20',
    defaultLabel: 'Pending Sync',
  },
  absent: {
    classes: 'bg-error-container text-on-error-container border-error/20',
    defaultLabel: 'Absent',
  },
  failed: {
    classes: 'bg-error-container text-on-error-container border-error/20',
    defaultLabel: 'Failed',
  },
  neutral: {
    classes: 'bg-surface-container text-on-surface-variant border-outline',
    defaultLabel: 'Status',
  },
};

export function StatusBadge({ status = 'neutral', label, className = '' }) {
  const config = BADGE_STYLES[status] || BADGE_STYLES.neutral;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 font-sans text-xs font-medium leading-none ${config.classes} ${className}`}
    >
      {label || config.defaultLabel}
    </span>
  );
}
