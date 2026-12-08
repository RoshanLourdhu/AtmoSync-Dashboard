import { Activity, Droplets, Thermometer, Waves } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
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
  SnowflakePendingBanner,
} from "../components/StatusStates";
import type { ContainerSummary, SensorReadingPoint } from "../types/api";

export function SensorMonitoringPage() {
  const [containers, setContainers] = useState<ContainerSummary[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [readings, setReadings] = useState<SensorReadingPoint[]>([]);
  const [metricFocus, setMetricFocus] = useState<"ALL" | "TEMP" | "HUMIDITY" | "VIBRATION">("ALL");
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
      .getContainerSensors(selected)
      .then((res) => {
        setReadings(res.data);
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

  const latest = readings[readings.length - 1];

  return (
    <div className="space-y-5">
      {isPreview && <SnowflakePendingBanner reason={previewReason} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-white">
          Environmental Sensor Monitoring
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={metricFocus}
            onChange={(e) => setMetricFocus(e.target.value as "ALL" | "TEMP" | "HUMIDITY" | "VIBRATION")}
            className="rounded-lg border border-[#1E3252] bg-[#0C1729] px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="ALL">All Metrics</option>
            <option value="TEMP">Temperature Only</option>
            <option value="HUMIDITY">Humidity Only</option>
            <option value="VIBRATION">Vibration Only</option>
          </select>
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
      </div>

      {latest && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard
            title="Latest Temperature"
            value={`${latest.temperature.toFixed(2)} °C`}
            subtitle={latest.commodity}
            accent="amber"
            icon={<Thermometer className="h-4 w-4" />}
          />
          <KpiCard
            title="Latest Humidity"
            value={`${latest.humidity.toFixed(2)} %`}
            accent="cyan"
            icon={<Droplets className="h-4 w-4" />}
          />
          <KpiCard
            title="Latest Vibration"
            value={`${latest.vibration.toFixed(3)} g`}
            accent="emerald"
            icon={<Waves className="h-4 w-4" />}
          />
          <KpiCard
            title="Readings Loaded"
            value={readings.length}
            subtitle={latest.recorded_at.slice(0, 19).replace("T", " ")}
            accent="cyan"
            icon={<Activity className="h-4 w-4" />}
          />
        </div>
      )}

      <div className="h-80 rounded-xl border border-[#1E3252] bg-[#0C1729] p-4">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={readings}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1E3252" />
            <XAxis
              dataKey="recorded_at"
              tick={{ fill: "#94a3b8", fontSize: 10 }}
              tickFormatter={(v) => String(v).slice(11, 19)}
            />
            <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
            <Tooltip contentStyle={{ backgroundColor: "#0C1729", borderColor: "#1E3252" }} />
            <Legend />
            {(metricFocus === "ALL" || metricFocus === "TEMP") && (
              <Line type="monotone" dataKey="temperature" name="Temp (°C)" stroke="#f59e0b" dot={false} />
            )}
            {(metricFocus === "ALL" || metricFocus === "HUMIDITY") && (
              <Line type="monotone" dataKey="humidity" name="Humidity (%)" stroke="#06b6d4" dot={false} />
            )}
            {(metricFocus === "ALL" || metricFocus === "VIBRATION") && (
              <Line type="monotone" dataKey="vibration" name="Vibration (g)" stroke="#a78bfa" dot={false} />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
