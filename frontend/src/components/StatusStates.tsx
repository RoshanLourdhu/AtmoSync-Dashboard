import { AlertTriangle, Inbox, Loader2 } from "lucide-react";

export function LoadingState({ label = "Loading cold-chain telemetry..." }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 rounded-xl border border-[#1E3252] bg-[#0C1729] p-10 text-slate-300">
      <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-5 text-rose-200">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
        <div>
          <div className="text-sm font-semibold">Data Service Unavailable</div>
          <div className="mt-1 text-xs text-rose-200/80">{message}</div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => (onRetry ? onRetry() : window.location.reload())}
        className="rounded-lg border border-rose-400/40 bg-rose-900/40 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-900/70"
      >
        Retry
      </button>
    </div>
  );
}

export function EmptyState({ message = "No records available." }: { message?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-[#1E3252] bg-[#0C1729] p-8 text-sm text-slate-400">
      <Inbox className="h-4 w-4" />
      <span>{message}</span>
    </div>
  );
}

export function RiskBadge({ level }: { level: string }) {
  const normalized = level.toUpperCase();
  const cls =
    normalized === "CRITICAL"
      ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
      : normalized === "WARNING"
      ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
      : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}>
      {normalized}
    </span>
  );
}

export function SnowflakePendingBanner({ reason }: { reason?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/25 px-4 py-2 text-xs text-amber-200">
      <div>
        <strong className="text-amber-300">PREVIEW MODE:</strong> Live warehouse telemetry is
        currently unavailable. Displaying reference preview data.
      </div>
      {reason && <span className="text-[11px] text-amber-300/75">Status: {reason}</span>}
    </div>
  );
}
