import { AlertOctagon, Box, DollarSign, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiWithFallback } from "../api/client";
import { KpiCard } from "../components/KpiCard";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  RiskBadge,
  SnowflakePendingBanner,
} from "../components/StatusStates";
import type { AlertItem, OverviewResponse } from "../types/api";

export function OverviewPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [isPreview, setIsPreview] = useState(false);
  const [previewReason, setPreviewReason] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([apiWithFallback.getOverview(), apiWithFallback.getAlerts()])
      .then(([ov, al]) => {
        setData(ov.data);
        setAlerts(al.data);
        setIsPreview(ov.isPreview || al.isPreview);
        setPreviewReason(ov.reason || al.reason);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (!data) return <EmptyState />;

  const chartData = data.containers.map((c) => ({
    container: `${c.container_id} (${c.commodity})`,
    spoilagePct: Math.round(c.spoilage_score * 100),
    ttsHours: c.estimated_time_to_spoilage_hours ?? 0,
  }));

  return (
    <div className="space-y-6">
      {isPreview && <SnowflakePendingBanner reason={previewReason} />}
      <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 px-4 py-2.5 text-xs text-cyan-200">
        {data.data_source_note}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Containers Monitored"
          value={data.containers_monitored}
          subtitle={`${data.total_sensor_readings} total readings`}
          accent="cyan"
          icon={<Box className="h-4 w-4" />}
        />
        <KpiCard
          title="Critical Risk Containers"
          value={data.critical_risk_containers}
          subtitle={`${data.warning_risk_containers} warning / ${data.normal_risk_containers} normal`}
          accent="rose"
          icon={<AlertOctagon className="h-4 w-4" />}
        />
        <KpiCard
          title="Estimated Net Benefit"
          value={`₹${data.total_net_arbitrage_benefit.toLocaleString()}`}
          subtitle={`${data.reroute_candidates} feasible reroute candidate(s)`}
          accent="emerald"
          icon={<DollarSign className="h-4 w-4" />}
        />
        <KpiCard
          title="Data Quality Pass Rate"
          value={`${data.data_quality_pass_rate_pct}%`}
          subtitle="Validated telemetry events"
          accent="amber"
          icon={<ShieldCheck className="h-4 w-4" />}
        />
      </div>

      <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Active Container Fleet</h2>
          <Link
            to="/tracking"
            className="rounded-lg bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/30"
          >
            Open 3D Tracking →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1E3252] text-slate-400">
              <tr>
                <th className="py-2 pr-4">Container</th>
                <th className="py-2 pr-4">Commodity</th>
                <th className="py-2 pr-4">Temp (°C)</th>
                <th className="py-2 pr-4">Humidity (%)</th>
                <th className="py-2 pr-4">Risk</th>
                <th className="py-2 pr-4">Est. Spoilage</th>
                <th className="py-2 pr-4">Recommended Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E3252]/60">
              {data.containers.map((c) => (
                <tr key={c.container_id} className="hover:bg-[#111F36]/70">
                  <td className="py-2.5 pr-4 font-semibold text-white">{c.container_id}</td>
                  <td className="py-2.5 pr-4 text-slate-300">{c.commodity}</td>
                  <td className="py-2.5 pr-4 text-amber-300">{c.temperature.toFixed(2)}</td>
                  <td className="py-2.5 pr-4 text-cyan-300">{c.humidity.toFixed(2)}</td>
                  <td className="py-2.5 pr-4">
                    <RiskBadge level={c.risk_level} />
                  </td>
                  <td className="py-2.5 pr-4 text-slate-300">
                    {c.estimated_time_to_spoilage_hours?.toFixed(1) ?? "—"} hrs
                  </td>
                  <td className="py-2.5 pr-4 text-emerald-300">
                    {c.logistics_action_recommendation ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="rounded-xl border border-rose-500/30 bg-[#0C1729] p-5">
          <h2 className="mb-3 text-sm font-semibold text-rose-300">
            Active Critical / Warning Alerts ({alerts.length})
          </h2>
          <div className="space-y-2">
            {alerts.map((a) => (
              <div
                key={`${a.container_id}-${a.timestamp}`}
                className="rounded-lg border border-[#1E3252] bg-[#111F36] px-3 py-2 text-xs text-slate-200"
              >
                {a.message}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">
            Fleet Spoilage Risk vs. Remaining Shelf Life
          </h2>
          <div className="flex gap-2 text-xs">
            <Link to="/sensors" className="text-cyan-300 hover:underline">
              Sensor Telemetry →
            </Link>
            <Link to="/routes" className="text-emerald-300 hover:underline">
              Route Arbitrage →
            </Link>
          </div>
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E3252" />
              <XAxis dataKey="container" tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <Tooltip contentStyle={{ backgroundColor: "#0C1729", borderColor: "#1E3252" }} />
              <Legend />
              <Bar dataKey="spoilagePct" name="Spoilage Score (%)" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              <Bar dataKey="ttsHours" name="Est. Time to Spoilage (hrs)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
