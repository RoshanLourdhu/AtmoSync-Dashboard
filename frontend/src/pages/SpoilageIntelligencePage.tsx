import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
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
import type { ContainerSummary, SpoilageRiskPoint } from "../types/api";

export function SpoilageIntelligencePage() {
  const [containers, setContainers] = useState<ContainerSummary[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [history, setHistory] = useState<SpoilageRiskPoint[]>([]);
  const [isPreview, setIsPreview] = useState(false);
  const [previewReason, setPreviewReason] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiWithFallback
      .getContainers()
      .then((res) => {
        setContainers(res.data);
        setIsPreview(res.isPreview);
        setPreviewReason(res.reason);
        if (res.data[0]) setSelected(res.data[0].container_id);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selected) return;
    apiWithFallback
      .getContainerRisk(selected)
      .then((res) => {
        setHistory(res.data.slice(-15).reverse());
        if (res.isPreview) {
          setIsPreview(true);
          setPreviewReason(res.reason);
        }
      })
      .catch((e: Error) => setError(e.message));
  }, [selected]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (!containers.length) return <EmptyState />;

  const latest = history[0];
  const chartData = [...history].reverse().map((h) => ({
    time: h.recorded_at.slice(11, 19),
    scorePct: Math.round(h.spoilage_score * 100),
    ttsHours: h.estimated_time_to_spoilage_hours ?? 0,
  }));

  return (
    <div className="space-y-5">
      {isPreview && <SnowflakePendingBanner reason={previewReason} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white">
          Spoilage Risk &amp; Remaining Shelf Life
        </h2>
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="rounded-lg border border-[#1E3252] bg-[#0C1729] px-3 py-1.5 text-xs text-white"
        >
          {containers.map((c) => (
            <option key={c.container_id} value={c.container_id}>
              {c.container_id} — {c.commodity}
            </option>
          ))}
        </select>
      </div>

      {latest && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            title="Rolling Temp / Threshold"
            value={`${(latest.rolling_avg_temp ?? latest.temperature).toFixed(2)} °C`}
            subtitle={`Threshold: ${latest.temp_threshold_c ?? "—"} °C`}
            accent="amber"
          />
          <KpiCard
            title="Temp Exposure Factor"
            value={latest.temperature_exposure_factor?.toFixed(2) ?? "0.00"}
            accent="rose"
          />
          <KpiCard
            title="Humidity Exposure Factor"
            value={latest.humidity_exposure_factor?.toFixed(2) ?? "0.00"}
            accent="cyan"
          />
          <KpiCard
            title="Est. Remaining Shelf Life"
            value={`${latest.estimated_remaining_shelf_life?.toFixed(1) ?? "—"} %`}
            subtitle={`TTS: ${latest.estimated_time_to_spoilage_hours?.toFixed(1) ?? "—"} hrs`}
            accent="emerald"
          />
        </div>
      )}

      {chartData.length > 0 && (
        <div className="h-64 rounded-xl border border-[#1E3252] bg-[#0C1729] p-4">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E3252" />
              <XAxis dataKey="time" tick={{ fill: "#94a3b8", fontSize: 10 }} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <Tooltip contentStyle={{ backgroundColor: "#0C1729", borderColor: "#1E3252" }} />
              <Legend />
              <Area
                type="monotone"
                dataKey="scorePct"
                name="Spoilage Score (%)"
                stroke="#f43f5e"
                fill="#f43f5e"
                fillOpacity={0.2}
              />
              <Area
                type="monotone"
                dataKey="ttsHours"
                name="Est. TTS (hrs)"
                stroke="#06b6d4"
                fill="#06b6d4"
                fillOpacity={0.15}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#1E3252] bg-[#0C1729] p-4">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#1E3252] text-slate-400">
            <tr>
              <th className="py-2 pr-4">Recorded At</th>
              <th className="py-2 pr-4">Rolling Temp</th>
              <th className="py-2 pr-4">Temp Factor</th>
              <th className="py-2 pr-4">Hum Factor</th>
              <th className="py-2 pr-4">Score</th>
              <th className="py-2 pr-4">Risk</th>
              <th className="py-2 pr-4">Est. TTS (hrs)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E3252]/60">
            {history.map((h) => (
              <tr key={`${h.container_id}-${h.recorded_at}`}>
                <td className="py-2 pr-4 text-slate-300">{h.recorded_at}</td>
                <td className="py-2 pr-4 text-amber-300">{h.rolling_avg_temp ?? h.temperature} °C</td>
                <td className="py-2 pr-4 text-slate-300">{h.temperature_exposure_factor ?? "—"}</td>
                <td className="py-2 pr-4 text-slate-300">{h.humidity_exposure_factor ?? "—"}</td>
                <td className="py-2 pr-4 font-semibold text-white">{h.spoilage_score}</td>
                <td className="py-2 pr-4">
                  <RiskBadge level={h.risk_level} />
                </td>
                <td className="py-2 pr-4 text-cyan-300">
                  {h.estimated_time_to_spoilage_hours?.toFixed(1) ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
