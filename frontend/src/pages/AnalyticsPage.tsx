import { AlertCircle, BarChart3, CheckCircle2, ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { SupersetHealthResponse } from "../types/api";

const CONFIGURED_SUPERSET_URL = (import.meta.env.VITE_SUPERSET_URL ?? "").trim();

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(url);
}

export function AnalyticsPage() {
  const [status, setStatus] = useState<SupersetHealthResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [launchFeedback, setLaunchFeedback] = useState<string | null>(null);

  const checkSuperset = async () => {
    setChecking(true);
    setLaunchFeedback(null);
    setCheckError(null);
    try {
      const res = await api.getSupersetHealth();
      setStatus(res);
    } catch (err) {
      setStatus(null);
      setCheckError(
        err instanceof Error ? err.message : "Unable to reach backend Superset health check."
      );
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void checkSuperset();
  }, []);

  const isReachable = status?.status === "LIVE" && status.dashboard_reachable;
  const backendSupersetUrl =
    status?.url && (!isLocalhostUrl(status.url) || import.meta.env.DEV)
      ? status.url
      : "";
  const targetUrl = CONFIGURED_SUPERSET_URL || backendSupersetUrl;
  const isConfigured = Boolean(targetUrl);

  const handleLaunchSuperset = () => {
    setLaunchFeedback(null);
    if (!isConfigured) {
      setLaunchFeedback(
        "Apache Superset is not configured for this environment (VITE_SUPERSET_URL is unset)."
      );
      return;
    }
    if (!isReachable) {
      setLaunchFeedback(
        status?.detail ||
          "Apache Superset is currently unreachable. Verify the Superset service is running and retry."
      );
      return;
    }
    const opened = window.open(targetUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      setLaunchFeedback(
        "Your browser blocked the new tab popup. Allow popups for this site or use the direct dashboard link below."
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-400">
              <BarChart3 className="h-4 w-4" />
              <span>Detailed Business Intelligence</span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-white">
              Apache Superset — Cold-Chain Operations &amp; Quality Intelligence
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-300">
              AtmoSync Command Centre handles live operational monitoring, while Apache Superset
              provides deep historical BI dashboards with 5 datasets, 12 charts/KPIs, 10 native
              filters, and 30-second auto-refresh.
            </p>
          </div>

          <div className="flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={handleLaunchSuperset}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-cyan-400"
            >
              Launch Superset Dashboard <ExternalLink className="h-4 w-4" />
            </button>
            {isConfigured ? (
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-cyan-300 hover:underline"
              >
                Direct link: {targetUrl}
              </a>
            ) : (
              <span className="text-[11px] text-slate-400">
                Superset URL not configured
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E3252] bg-[#111F36] px-4 py-3 text-xs">
          <div className="flex items-center gap-2">
            {checking ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin text-cyan-400" />
                <span className="text-slate-300">Checking Superset availability via backend...</span>
              </>
            ) : isReachable ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-300">
                  {status?.detail} ({targetUrl})
                </span>
              </>
            ) : (
              <>
                <AlertCircle className="h-4 w-4 text-amber-400" />
                <span className="text-amber-300">
                  {!isConfigured
                    ? "Apache Superset is not configured for this deployment (optional local BI service)."
                    : checkError || status?.detail || "Superset is currently unreachable."}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => void checkSuperset()}
            className="inline-flex items-center gap-1 rounded-md border border-[#1E3252] bg-[#0C1729] px-2.5 py-1 text-xs text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3 w-3 ${checking ? "animate-spin" : ""}`} /> Check Status
          </button>
        </div>

        {launchFeedback && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
            {launchFeedback}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[#1E3252] bg-[#111F36] p-5">
          <h3 className="text-sm font-semibold text-white">Superset Dashboard ID 1</h3>
          <p className="mt-1 text-xs text-slate-400">
            {isConfigured ? targetUrl : "Not configured (optional local BI deployment)"}
          </p>
          <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
            <li>• Temperature, Humidity &amp; Vibration monitoring</li>
            <li>• Spoilage Risk &amp; Sensor Data Quality donuts</li>
            <li>• Time-to-Spoilage, Route Feasibility &amp; Net Benefit</li>
          </ul>
        </div>
        <div className="rounded-xl border border-[#1E3252] bg-[#111F36] p-5">
          <h3 className="text-sm font-semibold text-white">Integrated Data Quality Monitor</h3>
          <p className="mt-1 text-xs text-slate-400">Built directly into AtmoSync Command Centre</p>
          <p className="mt-3 text-xs text-slate-300">
            Telemetry quality profiling, schema checks, dashboard configuration validation, and
            report downloads are integrated directly into the Data Quality page.
          </p>
        </div>
      </div>
    </div>
  );
}
