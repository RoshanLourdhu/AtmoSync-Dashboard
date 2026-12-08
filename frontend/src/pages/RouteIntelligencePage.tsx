import { CheckCircle2, Clock, Compass, Navigation, ShieldAlert, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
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
import {
  EmptyState,
  ErrorState,
  LoadingState,
  RiskBadge,
  SnowflakePendingBanner,
} from "../components/StatusStates";
import type { EnrichedRouteOption, RouteNavigationResponse } from "../types/api";

function formatArrivalTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RouteIntelligencePage() {
  const navigate = useNavigate();
  const [nav, setNav] = useState<RouteNavigationResponse | null>(null);
  const [selectedContainerId, setSelectedContainerId] = useState<string>("");
  const [selectedDestCity, setSelectedDestCity] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "FEASIBLE" | "PROFITABLE">("ALL");
  const [isPreview, setIsPreview] = useState(false);
  const [previewReason, setPreviewReason] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiWithFallback
      .getRoutesNavigation()
      .then((res) => {
        setNav(res.data);
        setIsPreview(res.isPreview);
        setPreviewReason(res.reason);
        const first =
          res.data.containers.find((c) => c.risk_level === "CRITICAL") ??
          res.data.containers[0];
        if (first) {
          setSelectedContainerId(first.container_id);
          setSelectedDestCity(first.recommended_destination ?? "");
        }
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const activeContainer = useMemo(
    () =>
      nav?.containers.find((c) => c.container_id === selectedContainerId) ??
      nav?.containers[0],
    [nav, selectedContainerId]
  );

  const shipmentRoutes = useMemo(() => {
    if (!nav || !activeContainer) return [];
    return nav.routes.filter((r) => r.container_id === activeContainer.container_id);
  }, [nav, activeContainer]);

  const filteredRoutes = useMemo(() => {
    return shipmentRoutes.filter((r) => {
      if (statusFilter === "FEASIBLE" && !r.is_route_feasible) return false;
      if (statusFilter === "PROFITABLE" && r.estimated_net_benefit <= 0) return false;
      return true;
    });
  }, [shipmentRoutes, statusFilter]);

  const baselineRoute = useMemo(
    () => shipmentRoutes.find((r) => r.is_baseline_destination) ?? shipmentRoutes[0],
    [shipmentRoutes]
  );

  const selectedRoute: EnrichedRouteOption | undefined = useMemo(
    () =>
      shipmentRoutes.find((r) => r.destination_city === selectedDestCity) ??
      shipmentRoutes.find(
        (r) => r.destination_city === activeContainer?.recommended_destination
      ) ??
      baselineRoute,
    [shipmentRoutes, selectedDestCity, activeContainer, baselineRoute]
  );

  if (loading) return <LoadingState label="Loading route intelligence..." />;
  if (error) return <ErrorState message={error} />;
  if (!nav || !activeContainer || !shipmentRoutes.length) return <EmptyState />;

  const chartData = filteredRoutes.map((r) => ({
    market: `${r.destination_city}${r.is_baseline_destination ? " (Current)" : ""}`,
    netRevenue: r.estimated_net_revenue,
    transportCost: r.estimated_transport_cost,
  }));

  const decision = activeContainer.decision ?? "CONTINUE CURRENT ROUTE";
  const decisionTone =
    decision === "HOLD / REVIEW"
      ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
      : decision === "REROUTE TO ALTERNATIVE MARKET"
      ? "border-emerald-500/40 bg-emerald-950/25 text-emerald-200"
      : "border-cyan-500/40 bg-cyan-950/25 text-cyan-200";

  return (
    <div className="space-y-6">
      {isPreview && <SnowflakePendingBanner reason={previewReason} />}

      {/* Header & Shipment Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Route Intelligence</h2>
          <p className="text-xs text-slate-400">
            Road Geometry: {nav.provider.road_geometry_provider ?? "OpenStreetMap"} • Traffic:{" "}
            {nav.provider.traffic_mode} • Costs &amp; Market Prices:{" "}
            {nav.provider.cost_mode} / SIMULATED
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeContainer.container_id}
            onChange={(e) => {
              const next = nav.containers.find((c) => c.container_id === e.target.value);
              setSelectedContainerId(e.target.value);
              setSelectedDestCity(next?.recommended_destination ?? "");
            }}
            className="rounded-lg border border-[#1E3252] bg-[#0C1729] px-3 py-1.5 text-xs font-medium text-white"
            aria-label="Select container"
          >
            {nav.containers.map((c) => (
              <option key={c.container_id} value={c.container_id}>
                {c.container_id} ({c.shipment_id}) — {c.commodity} [{c.risk_level}]
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-[#1E3252] bg-[#0C1729] p-0.5 text-xs">
            {(["ALL", "FEASIBLE", "PROFITABLE"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  statusFilter === mode
                    ? "bg-cyan-500/25 text-cyan-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {mode === "ALL" ? "All Markets" : mode === "FEASIBLE" ? "Feasible" : "Profitable"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Decision Recommendation Banner */}
      <div className={`rounded-xl border p-4 text-xs ${decisionTone}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {decision === "HOLD / REVIEW" ? (
              <ShieldAlert className="h-5 w-5 shrink-0 text-rose-400" />
            ) : decision === "REROUTE TO ALTERNATIVE MARKET" ? (
              <TrendingUp className="h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-cyan-400" />
            )}
            <div>
              <div className="text-sm font-bold">{decision}</div>
              <div className="mt-0.5 opacity-90">{activeContainer.rationale}</div>
            </div>
          </div>
          {selectedRoute && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/tracking?container=${encodeURIComponent(
                    activeContainer.container_id
                  )}&destination=${encodeURIComponent(selectedRoute.destination_city)}`
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
            >
              <Navigation className="h-3.5 w-3.5" />
              Inspect {selectedRoute.destination_city} on 3D Map
            </button>
          )}
        </div>
      </div>

      {/* Current Route vs Alternative Destination Market Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {filteredRoutes.map((r) => {
          const isSelected = selectedRoute?.destination_city === r.destination_city;
          const isRecommended =
            activeContainer.recommended_destination === r.destination_city && r.is_route_feasible;
          return (
            <button
              key={r.destination_city}
              type="button"
              onClick={() => setSelectedDestCity(r.destination_city)}
              className={`rounded-xl border p-4 text-left text-xs transition ${
                isSelected
                  ? "border-cyan-400 bg-cyan-950/25 shadow-lg shadow-cyan-500/10"
                  : r.is_route_feasible
                  ? "border-[#1E3252] bg-[#0C1729] hover:border-slate-500"
                  : "border-rose-500/30 bg-rose-950/15 opacity-80 hover:border-rose-400"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-white">
                  <Compass className={`h-4 w-4 ${isSelected ? "text-cyan-400" : "text-slate-400"}`} />
                  <span>{r.destination_city}</span>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    r.is_route_feasible
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-rose-500/40 bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {r.is_route_feasible ? "FEASIBLE" : "INFEASIBLE"}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                {r.is_baseline_destination && (
                  <span className="rounded bg-slate-700/70 px-1.5 py-0.5 text-slate-200">
                    Current Route
                  </span>
                )}
                {isRecommended && (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-semibold text-emerald-300">
                    Recommended
                  </span>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-y-1.5 text-slate-300">
                <div>Road Distance:</div>
                <div className="text-right font-medium text-white">
                  {r.road_distance_km ?? r.distance_km} km
                </div>
                <div>Travel Duration:</div>
                <div className="text-right font-medium text-white">
                  {(r.road_duration_hours ?? r.transit_hours).toFixed(1)}h (+{r.traffic_delay_hours}h)
                </div>
                <div>Est. Arrival:</div>
                <div className="text-right text-slate-200">
                  {formatArrivalTime(r.estimated_arrival_iso)}
                </div>
                <div>Safety Margin:</div>
                <div className="text-right font-medium text-cyan-300">
                  {r.remaining_safety_margin_hours ?? "—"}h
                </div>
                <div>Net Revenue (Est.):</div>
                <div className="text-right font-medium text-white">
                  ₹{r.estimated_net_revenue.toLocaleString()}
                </div>
                <div>Net Benefit:</div>
                <div
                  className={`text-right font-bold ${
                    r.estimated_net_benefit > 0
                      ? "text-emerald-300"
                      : r.estimated_net_benefit < 0
                      ? "text-rose-300"
                      : "text-slate-300"
                  }`}
                >
                  {r.estimated_net_benefit >= 0 ? "+" : ""}₹
                  {r.estimated_net_benefit.toLocaleString()}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Financial Comparison Chart */}
      {chartData.length > 0 && (
        <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              Destination Market Financial Comparison ({activeContainer.container_id} —{" "}
              {activeContainer.commodity})
            </h3>
            <span className="flex items-center gap-1.5 text-xs text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              Remaining Shelf Life: {activeContainer.estimated_remaining_shelf_life?.toFixed(1) ?? "—"}% (
              {activeContainer.estimated_time_to_spoilage_hours?.toFixed(1) ?? "—"}h)
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E3252" />
                <XAxis dataKey="market" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: "#0C1729", borderColor: "#1E3252" }} />
                <Legend />
                <Bar
                  dataKey="netRevenue"
                  name="Estimated Net Revenue (₹)"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="transportCost"
                  name="Estimated Transport Cost (₹)"
                  fill="#f59e0b"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Detailed Comparison Table */}
      <div className="overflow-x-auto rounded-xl border border-[#1E3252] bg-[#0C1729] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white">
            Destination Market Comparison Matrix
          </h3>
          <RiskBadge level={activeContainer.risk_level} />
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#1E3252] text-slate-400">
            <tr>
              <th className="py-2 pr-3">Destination Market</th>
              <th className="py-2 pr-3">Road Dist (km)</th>
              <th className="py-2 pr-3">Duration + Traffic</th>
              <th className="py-2 pr-3">Arrival Time</th>
              <th className="py-2 pr-3">Safety Margin</th>
              <th className="py-2 pr-3">Transport Cost (Est.)</th>
              <th className="py-2 pr-3">Gross Revenue (Est.)</th>
              <th className="py-2 pr-3">Net Revenue (Est.)</th>
              <th className="py-2 pr-3">Net Benefit</th>
              <th className="py-2 pr-3">Feasibility</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E3252]/60">
            {filteredRoutes.map((r) => {
              const isSelected = selectedRoute?.destination_city === r.destination_city;
              return (
                <tr
                  key={r.destination_city}
                  onClick={() => setSelectedDestCity(r.destination_city)}
                  className={`cursor-pointer transition ${
                    isSelected ? "bg-cyan-950/30" : "hover:bg-[#111F36]/70"
                  }`}
                >
                  <td className="py-2.5 pr-3 font-semibold text-cyan-300">
                    {r.destination_city} {r.is_baseline_destination ? "(Current)" : ""}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-200">
                    {r.road_distance_km ?? r.distance_km}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">
                    {(r.road_duration_hours ?? r.transit_hours).toFixed(1)}h (+{r.traffic_delay_hours}h)
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">
                    {formatArrivalTime(r.estimated_arrival_iso)}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">
                    {r.remaining_safety_margin_hours ?? "—"}h
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">
                    ₹{r.estimated_transport_cost.toLocaleString()}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">
                    ₹{r.expected_gross_revenue.toLocaleString()}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-200">
                    ₹{r.estimated_net_revenue.toLocaleString()}
                  </td>
                  <td
                    className={`py-2.5 pr-3 font-semibold ${
                      r.estimated_net_benefit > 0 ? "text-emerald-400" : "text-slate-400"
                    }`}
                  >
                    {r.estimated_net_benefit >= 0 ? "+" : ""}₹
                    {r.estimated_net_benefit.toLocaleString()}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className={r.is_route_feasible ? "text-emerald-400" : "text-rose-400"}>
                      {r.is_route_feasible ? "FEASIBLE" : "INFEASIBLE"}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
