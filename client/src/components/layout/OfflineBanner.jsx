import { StatusBadge } from '../ui/StatusBadge';

export function OfflineBanner({ isOffline = false }) {
  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-warning/25 bg-warning/10 px-4 py-2.5 text-on-surface"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <StatusBadge status="offline" />
          <p className="font-sans text-sm font-medium">
            You are currently offline. Attendance can still be saved locally on this device.
          </p>
        </div>
      </div>
    </div>
  );
}
