import {
  Activity,
  BarChart3,
  Box,
  Compass,
  Navigation,
  RefreshCw,
  Server,
  ShieldCheck,
  Thermometer,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { api } from "../api/client";
import type { PipelineHealthResponse } from "../types/api";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: Box },
  { to: "/tracking", label: "3D Shipment Tracking", icon: Navigation },
  { to: "/sensors", label: "Sensor Monitoring", icon: Thermometer },
  { to: "/spoilage", label: "Spoilage Intelligence", icon: Activity },
  { to: "/routes", label: "Route Intelligence", icon: Compass },
  { to: "/data-quality", label: "Data Quality", icon: ShieldCheck },
  { to: "/operations", label: "System Operations", icon: Server },
  { to: "/analytics", label: "Superset Analytics", icon: BarChart3 },
];

export function Layout({ children }: { children: ReactNode }) {
  const [pipeline, setPipeline] = useState<PipelineHealthResponse | null>(null);
  const [healthChecked, setHealthChecked] = useState(false);

  const checkHealth = () => {
    setHealthChecked(false);
    api
      .getPipelineHealth()
      .then(setPipeline)
      .catch(() => setPipeline(null))
      .finally(() => setHealthChecked(true));
  };

  useEffect(() => {
    checkHealth();
  }, []);

  return (
    <div className="flex min-h-screen bg-[#060D1A] text-slate-100">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#1E3252] bg-[#0C1729] md:flex">
        <div className="border-b border-[#1E3252] px-5 py-5">
          <div className="text-xs font-bold uppercase tracking-widest text-cyan-400">
            AtmoSync
          </div>
          <div className="mt-1 text-sm font-semibold text-white">
            Cold-Chain Command Centre
          </div>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                    : "text-slate-300 hover:bg-[#111F36] hover:text-white"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-[#1E3252] p-4 text-xs text-slate-400">
          <div>BI Dashboard: Superset (:8088)</div>
          <div className="mt-1">AtmoSync Cold-Chain Operations</div>
        </div>
      </aside>

      <div className="flex flex-1 flex-col min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3252] bg-[#0C1729]/80 px-6 py-3.5 backdrop-blur">
          <div>
            <h1 className="text-base font-semibold text-white">
              AtmoSync – Intelligent Cold-Chain Command Centre
            </h1>
            <p className="text-xs text-slate-400">
              Cold-Chain Telemetry • Spoilage Analytics • Simulated Route &amp; Market Reference Data
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-[#1E3252] bg-[#111F36] px-3 py-1.5 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                pipeline?.overall_status === "LIVE"
                  ? "bg-emerald-400"
                  : pipeline?.overall_status === "DELAYED"
                  ? "bg-amber-400"
                  : "bg-rose-400"
              }`}
            />
            <span className="text-slate-300">
              {!healthChecked
                ? "Checking Status..."
                : pipeline
                ? `Pipeline: ${pipeline.overall_status}`
                : import.meta.env.DEV
                ? "PREVIEW MODE"
                : "Backend Unavailable"}
            </span>
            <button
              type="button"
              onClick={checkHealth}
              title="Retry live backend & Snowflake health check"
              className="ml-1 rounded p-0.5 text-slate-400 hover:bg-[#1E3252] hover:text-cyan-300"
            >
              <RefreshCw className={`h-3 w-3 ${!healthChecked ? "animate-spin" : ""}`} />
            </button>
          </div>
        </header>

        <nav className="flex gap-1 overflow-x-auto border-b border-[#1E3252] bg-[#0C1729] px-4 py-2 md:hidden">
          {NAV_ITEMS.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${
                  isActive
                    ? "bg-cyan-500/20 text-cyan-300"
                    : "text-slate-300 hover:bg-[#111F36]"
                }`
              }
            >
              {label}
            </NavLink>
          ))}
        </nav>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
