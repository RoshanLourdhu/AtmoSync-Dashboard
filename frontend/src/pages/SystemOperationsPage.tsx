import { Activity, RefreshCw, Server, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { KpiCard } from "../components/KpiCard";
import type { PipelineHealthResponse } from "../types/api";

const SERVICE_LABELS: Record<string, string> = {
  docker: "Docker Engine",
  kafka: "Kafka Broker",
  kafka_topic: "Kafka Topic (container-sensor-data)",
  sensor_simulator: "Sensor Simulator",
  kafka_consumer: "Kafka Consumer",
  snowflake: "Snowflake (ATMOSYNC_DB)",
  dbt: "dbt Analytics Scheduler",
  fastapi: "FastAPI Backend",
  superset: "Apache Superset",
  react_frontend: "React Frontend",
};

function StatusPill({ status }: { status: string }) {
  const s = status.toUpperCase();
  const cls =
    s === "LIVE"
      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
      : s === "DELAYED" || s === "STARTING"
      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
      : s === "PREVIEW"
      ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-300"
      : "border-rose-500/40 bg-rose-500/15 text-rose-300";
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>
      {s}
    </span>
  );
}

export function SystemOperationsPage() {
  const [health, setHealth] = useState<PipelineHealthResponse | null>(null);
  const [apiOfflineReason, setApiOfflineReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = () => {
    setLoading(true);
    api
      .getPipelineHealth()
      .then((res) => {
        setHealth(res);
        setApiOfflineReason(null);
      })
      .catch((err: Error) => {
        setHealth(null);
        setApiOfflineReason(err.message);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    refresh();
    const id = window.setInterval(refresh, 15000);
    return () => window.clearInterval(id);
  }, []);

  const overallStatus = health?.overall_status ?? (apiOfflineReason ? "OFFLINE" : "STARTING");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            System Operations &amp; Real-Time Pipeline Health
          </h2>
          <p className="text-xs text-slate-400">
            Read-only telemetry across Docker, Kafka, Simulator, Consumer, Snowflake ingestion
            freshness, dbt, FastAPI, and Superset.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={overallStatus} />
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E3252] bg-[#0C1729] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#111F36]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-cyan-400" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {apiOfflineReason && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/25 p-4 text-xs text-rose-200">
          <strong>FastAPI Backend Unreachable ({apiOfflineReason}):</strong> Start the local
          AtmoSync stack using <code>.\scripts\start_atmosync.ps1</code> to enable live pipeline
          health monitoring.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Overall Pipeline Status"
          value={overallStatus}
          subtitle={
            health
              ? `Checked ${health.checked_at.slice(11, 19)} UTC`
              : "Backend API offline"
          }
          accent={overallStatus === "LIVE" ? "emerald" : overallStatus === "DELAYED" ? "amber" : "rose"}
          icon={<Activity className="h-4 w-4" />}
        />
        <KpiCard
          title="Data Freshness Age"
          value={
            health?.freshness_age_seconds !== null && health?.freshness_age_seconds !== undefined
              ? `${health.freshness_age_seconds}s`
              : "—"
          }
          subtitle={`Threshold: ${health?.freshness_threshold_seconds ?? 120}s`}
          accent="cyan"
        />
        <KpiCard
          title="Latest Snowflake Event"
          value={
            health?.latest_ingested_at
              ? health.latest_ingested_at.slice(11, 19) + " UTC"
              : health?.latest_event_at
              ? health.latest_event_at.slice(11, 19) + " UTC"
              : "—"
          }
          subtitle={health?.latest_event_at?.slice(0, 10) ?? "No confirmed event"}
          accent="emerald"
        />
        <KpiCard
          title="Kafka Consumer Lag"
          value={
            health?.consumer_lag !== null && health?.consumer_lag !== undefined
              ? health.consumer_lag
              : "—"
          }
          subtitle="Pending messages across partitions"
          accent="amber"
          icon={<Server className="h-4 w-4" />}
        />
      </div>

      {/* 9-Service Status Grid */}
      {health && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Object.entries(health.services).map(([key, svc]) => (
            <div
              key={key}
              className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-4 text-xs space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-white">
                  {SERVICE_LABELS[key] ?? key}
                </span>
                <StatusPill status={svc.status} />
              </div>
              <div className="text-slate-300">{svc.detail}</div>
              <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-slate-400">
                <span>Source: {svc.ownership}</span>
                {svc.pid ? <span>PID: {svc.pid}</span> : null}
                {svc.latest_run_at ? <span>Last dbt: {svc.latest_run_at.slice(11, 19)} UTC</span> : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* PowerShell Launcher Instructions */}
      <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 text-xs space-y-2">
        <div className="flex items-center gap-2 font-semibold text-white">
          <Terminal className="h-4 w-4 text-cyan-400" />
          <span>Local Service Management (PowerShell Launcher)</span>
        </div>
        <p className="text-slate-400">
          Use the local service management commands from the project root to start or stop the
          AtmoSync pipeline:
        </p>
        <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2">
          <div className="rounded-lg border border-[#1E3252] bg-[#071121] p-3">
            <div className="font-semibold text-emerald-300">Start All AtmoSync Services</div>
            <code className="mt-1 block text-cyan-200">
              powershell -ExecutionPolicy Bypass -File .\scripts\start_atmosync.ps1
            </code>
          </div>
          <div className="rounded-lg border border-[#1E3252] bg-[#071121] p-3">
            <div className="font-semibold text-amber-300">Stop Tracked Services</div>
            <code className="mt-1 block text-cyan-200">
              powershell -ExecutionPolicy Bypass -File .\scripts\stop_atmosync.ps1
            </code>
          </div>
        </div>
      </div>
    </div>
  );
}
