import {
  ArrowDownUp,
  ArrowUp,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Fuel,
  GitCompare,
  LocateFixed,
  MapPin,
  Move,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  TrafficCone,
  X,
} from "lucide-react";
import maplibregl from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { apiWithFallback } from "../api/client";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  RiskBadge,
  SnowflakePendingBanner,
} from "../components/StatusStates";
import { TruckScene3D } from "../components/TruckScene3D";
import type {
  ContainerDecisionSummary,
  EnrichedRouteOption,
  RouteNavigationResponse,
} from "../types/api";
import {
  advanceProgressDeterministic,
  buildPolylineMetrics,
  getActiveTurnGuidance,
  samplePolylineAtProgress,
} from "../utils/navigation";

const CITY_COORDS: Record<string, [number, number]> = {
  Hosur: [77.8253, 12.7409],
  Bengaluru: [77.5946, 12.9716],
  Chennai: [80.2707, 13.0827],
  Hyderabad: [78.4867, 17.385],
  Mumbai: [72.8777, 19.076],
};

const BASE_TRUCK_SPEED_KMH = 62;

function TurnIcon({ modifier, type }: { modifier: string; type: string }) {
  const m = modifier.toLowerCase();
  if (type === "arrive") return <Flag className="h-5 w-5 text-emerald-400" />;
  if (m.includes("uturn")) return <RotateCcw className="h-5 w-5 text-amber-300" />;
  if (m.includes("left")) return <CornerUpLeft className="h-5 w-5 text-cyan-300" />;
  if (m.includes("right")) return <CornerUpRight className="h-5 w-5 text-cyan-300" />;
  return <ArrowUp className="h-5 w-5 text-cyan-300" />;
}

export function Tracking3DPage() {
  const [searchParams] = useSearchParams();
  const [navData, setNavData] = useState<RouteNavigationResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [selectedDest, setSelectedDest] = useState<string>("");
  const [progress, setProgress] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);
  const [mapFollowMode, setMapFollowMode] = useState<"follow" | "explore">("follow");
  const [selectedMarketPanel, setSelectedMarketPanel] = useState<EnrichedRouteOption | null>(null);
  const [showRerouteRationale, setShowRerouteRationale] = useState<boolean>(false);
  const [isPreview, setIsPreview] = useState(false);
  const [previewReason, setPreviewReason] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const truckMarkerRef = useRef<maplibregl.Marker | null>(null);
  const truckArrowElRef = useRef<HTMLDivElement | null>(null);
  const staticMarkersRef = useRef<maplibregl.Marker[]>([]);
  const lastCamUpdateRef = useRef<number>(0);

  useEffect(() => {
    apiWithFallback
      .getRoutesNavigation()
      .then((res) => {
        setNavData(res.data);
        setIsPreview(res.isPreview);
        setPreviewReason(res.reason);
        const qContainer = searchParams.get("container");
        const qDest = searchParams.get("destination");
        const matched =
          (qContainer && res.data.containers.find((c) => c.container_id === qContainer)) ||
          res.data.containers.find((c) => c.risk_level === "CRITICAL") ||
          res.data.containers[0];
        if (matched) {
          setSelectedId(matched.container_id);
          setSelectedDest(qDest || matched.recommended_destination || "Chennai");
        }
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const containers: ContainerDecisionSummary[] = navData?.containers ?? [];
  const activeContainer = useMemo(
    () => containers.find((c) => c.container_id === selectedId) ?? containers[0],
    [containers, selectedId]
  );

  const containerRoutes: EnrichedRouteOption[] = useMemo(
    () =>
      (navData?.routes ?? []).filter(
        (r) => r.container_id === activeContainer?.container_id
      ),
    [navData, activeContainer]
  );

  const baselineRoute = useMemo(
    () => containerRoutes.find((r) => r.is_baseline_destination) ?? containerRoutes[0],
    [containerRoutes]
  );

  const recommendedDest =
    activeContainer?.recommended_destination &&
    CITY_COORDS[activeContainer.recommended_destination]
      ? activeContainer.recommended_destination
      : baselineRoute?.destination_city ?? "Chennai";

  const recommendedRoute = useMemo(
    () => containerRoutes.find((r) => r.destination_city === recommendedDest) ?? baselineRoute,
    [containerRoutes, recommendedDest, baselineRoute]
  );

  const activeRoute = useMemo(
    () =>
      containerRoutes.find((r) => r.destination_city === selectedDest) ??
      recommendedRoute ??
      baselineRoute,
    [containerRoutes, selectedDest, recommendedRoute, baselineRoute]
  );

  const polylineMetrics = useMemo(() => {
    const pts = activeRoute?.polyline?.length ? activeRoute.polyline : [];
    return buildPolylineMetrics(pts);
  }, [activeRoute]);

  const navSample = useMemo(
    () =>
      samplePolylineAtProgress(
        polylineMetrics,
        progress,
        activeRoute?.road_distance_km ?? activeRoute?.distance_km
      ),
    [polylineMetrics, progress, activeRoute?.road_distance_km, activeRoute?.distance_km]
  );

  const turnGuidance = useMemo(
    () =>
      getActiveTurnGuidance(
        activeRoute?.steps,
        navSample.distanceCoveredKm,
        navSample.totalDistanceKm
      ),
    [activeRoute?.steps, navSample.distanceCoveredKm, navSample.totalDistanceKm]
  );

  const effectiveSpeedKmh =
    isPlaying && !(direction === 1 && navSample.arrived) && !(direction === -1 && navSample.progress <= 0)
      ? Math.round(BASE_TRUCK_SPEED_KMH * speedMultiplier)
      : 0;

  const etaHoursRemaining = useMemo(() => {
    if (!activeRoute) return 0;
    const totalHours =
      (activeRoute.road_duration_hours ?? activeRoute.transit_hours) +
      (activeRoute.traffic_delay_hours ?? 0);
    return Number(Math.max(0, totalHours * (1 - navSample.progress)).toFixed(1));
  }, [activeRoute, navSample.progress]);

  const journeyStatus = navSample.arrived
    ? "ARRIVED"
    : isPlaying
    ? direction === -1
      ? "REVERSING"
      : "NAVIGATING"
    : navSample.progress > 0
    ? "PAUSED"
    : "READY";

  // Deterministic requestAnimationFrame road-following navigation (forward & reverse)
  useEffect(() => {
    if (!isPlaying || !activeRoute) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dtSec = Math.min(0.2, (now - lastTs) / 1000);
      lastTs = now;
      setProgress((prev) => {
        const next = advanceProgressDeterministic(
          prev,
          dtSec,
          BASE_TRUCK_SPEED_KMH,
          speedMultiplier,
          activeRoute.road_distance_km || activeRoute.distance_km || polylineMetrics.totalDistanceKm,
          direction
        );
        if ((direction === 1 && next >= 1) || (direction === -1 && next <= 0)) {
          setIsPlaying(false);
        }
        return next;
      });
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, speedMultiplier, direction, activeRoute, polylineMetrics.totalDistanceKm]);

  // Initialize MapLibre map + Free Explore auto-switch on manual drag
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [78.4, 13.0],
      zoom: 7.2,
      pitch: 35,
    });
    map.on("dragstart", () => {
      setMapFollowMode("explore");
    });
    mapRef.current = map;
    return () => {
      staticMarkersRef.current.forEach((m) => m.remove());
      staticMarkersRef.current = [];
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [loading]);

  // Render prominent cyan selected route + subdued alternative routes + toll plazas + markets
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeContainer || !activeRoute) return;

    const renderMapLayers = () => {
      const features: GeoJSON.Feature[] = [];
      containerRoutes.forEach((rt) => {
        if (!rt.polyline?.length) return;
        const isSelected = rt.destination_city === activeRoute.destination_city;
        features.push({
          type: "Feature",
          properties: { kind: isSelected ? "active" : "alternative" },
          geometry: { type: "LineString", coordinates: rt.polyline },
        });
      });

      const geojson: GeoJSON.FeatureCollection = { type: "FeatureCollection", features };
      const src = map.getSource("atmosync-routes") as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData(geojson);
      } else {
        map.addSource("atmosync-routes", { type: "geojson", data: geojson });
        map.addLayer({
          id: "route-alternative",
          type: "line",
          source: "atmosync-routes",
          filter: ["==", ["get", "kind"], "alternative"],
          paint: { "line-color": "#64748b", "line-width": 2.5, "line-dasharray": [2, 2], "line-opacity": 0.7 },
        });
        map.addLayer({
          id: "route-active",
          type: "line",
          source: "atmosync-routes",
          filter: ["==", ["get", "kind"], "active"],
          paint: { "line-color": "#06b6d4", "line-width": 5 },
        });
      }

      staticMarkersRef.current.forEach((m) => m.remove());
      staticMarkersRef.current = [];

      const originName = activeContainer.origin_city ?? "Hosur";
      const originCoord = CITY_COORDS[originName] ?? CITY_COORDS.Hosur;
      const originEl = document.createElement("div");
      originEl.className =
        "rounded-full border border-white/80 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white shadow";
      originEl.textContent = `Origin: ${originName}`;
      staticMarkersRef.current.push(
        new maplibregl.Marker({ element: originEl, anchor: "bottom" })
          .setLngLat(originCoord)
          .addTo(map)
      );

      (activeRoute.toll_plazas ?? []).forEach((toll) => {
        const tollEl = document.createElement("div");
        tollEl.className =
          "h-2.5 w-2.5 rounded-full border border-amber-200 bg-amber-500 shadow";
        tollEl.title = `${toll.name} — Est. ₹${toll.estimated_cost_inr}`;
        staticMarkersRef.current.push(
          new maplibregl.Marker({ element: tollEl }).setLngLat(toll.coords).addTo(map)
        );
      });

      containerRoutes.forEach((opt) => {
        const coords = CITY_COORDS[opt.destination_city];
        if (!coords) return;
        const isSelected = opt.destination_city === activeRoute.destination_city;
        const isRec = opt.destination_city === recommendedDest;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold shadow transition hover:scale-105 ${
          isSelected
            ? "border-white bg-cyan-400 text-slate-950"
            : isRec
            ? "border-cyan-300 bg-cyan-950/90 text-cyan-200"
            : !opt.is_route_feasible
            ? "border-rose-400 bg-rose-950/90 text-rose-200"
            : "border-emerald-400 bg-emerald-950/90 text-emerald-200"
        }`;
        btn.textContent = `${opt.destination_city}${isRec ? " ★" : opt.is_baseline_destination ? " (Base)" : ""}`;
        btn.onclick = () => {
          setSelectedDest(opt.destination_city);
          setSelectedMarketPanel(opt);
          setProgress(0);
          setIsPlaying(false);
        };
        staticMarkersRef.current.push(
          new maplibregl.Marker({ element: btn, anchor: "top" })
            .setLngLat(coords)
            .addTo(map)
        );
      });
    };

    if (map.isStyleLoaded()) {
      renderMapLayers();
    } else {
      map.once("load", renderMapLayers);
    }
  }, [activeContainer, activeRoute, containerRoutes, recommendedDest]);

  // Synchronize directional truck marker & Google Maps-style automatic camera follow
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeContainer) return;

    if (!truckMarkerRef.current) {
      const wrapper = document.createElement("div");
      const arrow = document.createElement("div");
      arrow.style.transform = `rotate(${navSample.bearingDeg}deg)`;
      arrow.className =
        "flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-cyan-400 text-xs font-black text-slate-950 shadow-lg shadow-cyan-500/60";
      arrow.textContent = "▲";
      wrapper.appendChild(arrow);
      truckArrowElRef.current = arrow;
      truckMarkerRef.current = new maplibregl.Marker({ element: wrapper })
        .setLngLat(navSample.coord)
        .addTo(map);
    } else {
      truckMarkerRef.current.setLngLat(navSample.coord);
      if (truckArrowElRef.current) {
        truckArrowElRef.current.style.transform = `rotate(${navSample.bearingDeg}deg)`;
      }
    }

    if (mapFollowMode === "follow") {
      const now = performance.now();
      if (now - lastCamUpdateRef.current > 220) {
        lastCamUpdateRef.current = now;
        map.easeTo({
          center: navSample.coord,
          bearing: navSample.bearingDeg,
          pitch: 42,
          padding: { top: 150, bottom: 30, left: 0, right: 0 },
          duration: 260,
          essential: true,
        });
      }
    }
  }, [activeContainer, navSample.coord, navSample.bearingDeg, mapFollowMode]);

  const handleToggleFollow = () => {
    if (mapFollowMode === "explore") {
      setMapFollowMode("follow");
      mapRef.current?.flyTo({
        center: navSample.coord,
        bearing: navSample.bearingDeg,
        zoom: 9.5,
        pitch: 42,
        padding: { top: 150, bottom: 30, left: 0, right: 0 },
        duration: 650,
      });
    } else {
      setMapFollowMode("explore");
    }
  };

  const handleFitOverview = () => {
    const map = mapRef.current;
    if (!map || !activeRoute?.polyline?.length) return;
    setMapFollowMode("explore");
    const bounds = new maplibregl.LngLatBounds(
      activeRoute.polyline[0],
      activeRoute.polyline[0]
    );
    activeRoute.polyline.forEach((pt) => bounds.extend(pt));
    map.fitBounds(bounds, { padding: 70, pitch: 0, bearing: 0, duration: 600 });
  };

  const handleSelectMarket = (opt: EnrichedRouteOption) => {
    setSelectedDest(opt.destination_city);
    setSelectedMarketPanel(opt);
    setProgress(0);
    setDirection(1);
    setIsPlaying(false);
  };

  const handleViewRerouting = () => {
    setSelectedDest(recommendedDest);
    setProgress(0);
    setDirection(1);
    setIsPlaying(true);
    setMapFollowMode("follow");
    setShowRerouteRationale(true);
    if (recommendedRoute) setSelectedMarketPanel(recommendedRoute);
  };

  if (loading) return <LoadingState label="Loading road-following navigation & 3D telemetry..." />;
  if (error) return <ErrorState message={error} />;
  if (!activeContainer || !activeRoute) return <EmptyState />;

  return (
    <div className="space-y-5">
      {isPreview && <SnowflakePendingBanner reason={previewReason} />}

      {/* Top Navigation & Simulation Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-200">
        <span>
          <strong>SIMULATED JOURNEY — NO LIVE GPS:</strong> Road Routing:{" "}
          <span className="font-semibold text-cyan-300">
            {activeRoute.route_geometry_source ?? "OpenStreetMap"}
          </span>{" "}
          • Traffic: <span className="font-semibold text-amber-300">{activeRoute.traffic_mode}</span>{" "}
          • Fuel &amp; Tolls:{" "}
          <span className="font-semibold text-amber-300">{activeRoute.cost_estimation_mode}</span>
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeContainer.container_id}
            onChange={(e) => {
              const next = containers.find((c) => c.container_id === e.target.value);
              setSelectedId(e.target.value);
              setSelectedDest(next?.recommended_destination ?? "Chennai");
              setSelectedMarketPanel(null);
              setProgress(0);
              setDirection(1);
              setIsPlaying(false);
            }}
            className="rounded-lg border border-[#1E3252] bg-[#0C1729] px-3 py-1.5 text-xs text-white"
          >
            {containers.map((c) => (
              <option key={c.container_id} value={c.container_id}>
                {c.container_id} — {c.commodity} ({c.risk_level})
              </option>
            ))}
          </select>

          <select
            value={speedMultiplier}
            onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
            className="rounded-lg border border-[#1E3252] bg-[#0C1729] px-2.5 py-1.5 text-xs text-slate-200"
            aria-label="Simulation speed"
          >
            <option value={0.5}>0.5x Speed</option>
            <option value={1}>1x Speed</option>
            <option value={2}>2x Speed</option>
            <option value={4}>4x Speed</option>
          </select>

          <button
            type="button"
            onClick={() => setDirection((d) => (d === 1 ? -1 : 1))}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              direction === -1
                ? "border-amber-400 bg-amber-500/20 text-amber-200"
                : "border-[#1E3252] bg-[#0C1729] text-slate-200 hover:bg-[#111F36]"
            }`}
            title="Toggle forward or reverse travel along the route"
          >
            <ArrowDownUp className="h-3.5 w-3.5" />
            {direction === 1 ? "Forward" : "Reverse"}
          </button>

          <button
            type="button"
            onClick={() => {
              if (direction === 1 && navSample.arrived) setProgress(0);
              if (direction === -1 && navSample.progress <= 0) setProgress(1);
              setIsPlaying((p) => !p);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {isPlaying ? "Pause" : navSample.progress > 0 && !navSample.arrived ? "Resume" : "Start Navigation"}
          </button>

          <button
            type="button"
            onClick={() => {
              setDirection(1);
              setProgress(0);
              setMapFollowMode("follow");
              setIsPlaying(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E3252] bg-[#111F36] px-3 py-1.5 text-xs text-slate-200 hover:bg-[#182c4d]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Replay
          </button>

          <button
            type="button"
            onClick={handleViewRerouting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <GitCompare className="h-3.5 w-3.5" /> View Rerouting
          </button>
        </div>
      </div>

      {/* Navigation Telemetry Strip */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#1E3252] bg-[#0C1729] p-3.5 text-xs sm:grid-cols-4 lg:grid-cols-7">
        <div>
          <div className="text-[11px] text-slate-400">Status</div>
          <div className="font-semibold text-cyan-300">{journeyStatus}</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Road</div>
          <div className="truncate font-medium text-white" title={turnGuidance.currentRoadName}>
            {turnGuidance.currentRoadName}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Position (Sim)</div>
          <div className="font-mono text-[11px] text-slate-200">
            {navSample.coord[1].toFixed(3)}°N, {navSample.coord[0].toFixed(3)}°E
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Route Progress</div>
          <div className="font-semibold text-white">{Math.round(navSample.progress * 100)}%</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Distance Remaining</div>
          <div className="font-semibold text-white">{navSample.distanceRemainingKm} km</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Est. Time Remaining</div>
          <div className="font-semibold text-emerald-300">{etaHoursRemaining} hrs</div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400">Simulation Speed</div>
          <div className="font-semibold text-amber-300">{effectiveSpeedKmh} km/h</div>
        </div>
      </div>

      {/* MAIN MAP + RIGHT SIDEBAR */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <div className="relative">
            <div
              ref={mapContainerRef}
              className="h-[480px] w-full overflow-hidden rounded-xl border border-[#1E3252] bg-[#071121]"
            />

            {/* Google Maps-style Turn-by-Turn Navigation Banner */}
            <div className="pointer-events-none absolute left-3 right-3 top-3 flex flex-wrap items-start justify-between gap-2">
              <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-cyan-500/40 bg-[#0C1729]/95 px-4 py-2.5 shadow-xl backdrop-blur">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-cyan-500/15">
                  <TurnIcon modifier={turnGuidance.nextModifier} type={turnGuidance.nextType} />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">
                    {turnGuidance.distanceToNextTurnLabel} • {turnGuidance.nextInstruction}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Current: {turnGuidance.currentRoadName}
                  </div>
                </div>
              </div>

              {/* Follow Truck / Free Explore + Fit Route Buttons */}
              <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#1E3252] bg-[#0C1729]/95 p-1 text-xs shadow-lg backdrop-blur">
                <button
                  type="button"
                  onClick={handleToggleFollow}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    mapFollowMode === "follow"
                      ? "bg-cyan-500 text-slate-950"
                      : "text-slate-300 hover:bg-[#111F36] hover:text-white"
                  }`}
                >
                  {mapFollowMode === "follow" ? (
                    <LocateFixed className="h-3.5 w-3.5" />
                  ) : (
                    <Move className="h-3.5 w-3.5" />
                  )}
                  {mapFollowMode === "follow" ? "Follow Truck" : "Free Explore"}
                </button>
                <button
                  type="button"
                  onClick={handleFitOverview}
                  className="rounded-lg px-2.5 py-1.5 text-slate-300 hover:bg-[#111F36] hover:text-white"
                >
                  Fit Route
                </button>
              </div>
            </div>

            {/* Upcoming Turns Strip */}
            {turnGuidance.upcomingTurns.length > 0 && (
              <div className="pointer-events-none absolute bottom-3 left-3 hidden max-w-xs rounded-xl border border-[#1E3252] bg-[#0C1729]/90 p-2.5 text-[11px] text-slate-300 backdrop-blur sm:block">
                <div className="mb-1 font-semibold text-cyan-300">Upcoming Turns</div>
                <div className="space-y-1">
                  {turnGuidance.upcomingTurns.map((st, idx) => (
                    <div key={`${st.cumulative_distance_km}-${idx}`} className="truncate">
                      • {st.instruction} ({Math.round(st.distance_m / 100) / 10} km)
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedMarketPanel && (
              <div className="absolute bottom-3 left-3 right-3 rounded-xl border border-cyan-500/40 bg-[#0C1729]/95 p-4 text-xs shadow-xl backdrop-blur sm:left-auto sm:w-96">
                <div className="flex items-center justify-between border-b border-[#1E3252] pb-2">
                  <div className="flex items-center gap-1.5 font-semibold text-white">
                    <MapPin className="h-3.5 w-3.5 text-cyan-400" />
                    <span>{selectedMarketPanel.destination_city} Market Breakdown</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMarketPanel(null)}
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-slate-300">
                  <div>Road Distance: {selectedMarketPanel.road_distance_km ?? selectedMarketPanel.distance_km} km</div>
                  <div>Transit: {(selectedMarketPanel.road_duration_hours ?? selectedMarketPanel.transit_hours).toFixed(1)}h</div>
                  <div>Traffic ({selectedMarketPanel.traffic_mode}): +{selectedMarketPanel.traffic_delay_hours}h</div>
                  <div>Price: ₹{selectedMarketPanel.market_price_per_kg}/kg</div>
                  <div>Fuel (Est.): ₹{selectedMarketPanel.estimated_fuel_cost.toLocaleString()}</div>
                  <div>Tolls ({selectedMarketPanel.toll_plaza_count} Est.): ₹{selectedMarketPanel.estimated_toll_cost.toLocaleString()}</div>
                  <div>Net Revenue: ₹{selectedMarketPanel.estimated_net_revenue.toLocaleString()}</div>
                  <div>
                    Feasible:{" "}
                    <span className={selectedMarketPanel.is_route_feasible ? "text-emerald-400" : "text-rose-400"}>
                      {selectedMarketPanel.is_route_feasible ? "YES" : "NO"}
                    </span>
                  </div>
                  <div className="col-span-2 font-semibold text-cyan-300">
                    Net Benefit vs Baseline: ₹{selectedMarketPanel.estimated_net_benefit.toLocaleString()}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Market Selector Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E3252] bg-[#0C1729] px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Compass className="h-4 w-4 text-cyan-400" />
              <span>
                Origin: <strong className="text-white">{activeContainer.origin_city ?? "Hosur"}</strong> →{" "}
                <strong className="text-cyan-300">{activeRoute.destination_city}</strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {containerRoutes.map((opt) => (
                <button
                  key={opt.destination_city}
                  type="button"
                  onClick={() => handleSelectMarket(opt)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                    activeRoute.destination_city === opt.destination_city
                      ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                      : "border-[#1E3252] bg-[#111F36] text-slate-300 hover:text-white"
                  }`}
                >
                  {opt.destination_city}
                  {opt.destination_city === recommendedDest ? " ★" : ""}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT SIDEBAR */}
        <div className="space-y-4">
          <TruckScene3D
            riskLevel={activeContainer.risk_level}
            bearingDeg={navSample.bearingDeg}
            isPlaying={isPlaying}
            progress={navSample.progress}
            distanceCoveredKm={navSample.distanceCoveredKm}
            speedKmh={effectiveSpeedKmh || BASE_TRUCK_SPEED_KMH}
          />
          <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-4 text-xs space-y-3">
            <div className="flex items-center justify-between border-b border-[#1E3252] pb-2">
              <div>
                <div className="font-semibold text-white">{activeContainer.container_id}</div>
                <div className="text-[11px] text-slate-400">{activeContainer.shipment_id}</div>
              </div>
              <RiskBadge level={activeContainer.risk_level} />
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-slate-300">
              <div>
                <div className="text-[11px] text-slate-400">Commodity</div>
                <div className="font-medium text-white">{activeContainer.commodity}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Target Market</div>
                <div className="font-medium text-cyan-300">{activeRoute.destination_city}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Temperature</div>
                <div className="font-medium text-amber-300">{activeContainer.temperature.toFixed(2)} °C</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Humidity / Vibration</div>
                <div className="font-medium text-cyan-300">
                  {activeContainer.humidity.toFixed(1)}% / {activeContainer.vibration.toFixed(3)}g
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Remaining Shelf Life</div>
                <div className="font-medium text-emerald-300">
                  {activeContainer.estimated_remaining_shelf_life?.toFixed(1) ?? "—"}% (
                  {activeContainer.estimated_time_to_spoilage_hours?.toFixed(1) ?? "—"}h TTS)
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Safety Margin Left</div>
                <div className="font-medium text-white">
                  {activeRoute.remaining_safety_margin_hours ?? "—"} hrs
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[#1E3252] bg-[#111F36] p-2.5 space-y-1 text-[11px]">
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1">
                  <TrafficCone className="h-3.5 w-3.5 text-amber-400" /> Traffic ({activeRoute.traffic_mode})
                </span>
                <span>{activeRoute.traffic_status} (+{activeRoute.traffic_delay_hours}h)</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1">
                  <Fuel className="h-3.5 w-3.5 text-cyan-400" /> Fuel ({activeRoute.cost_estimation_mode})
                </span>
                <span>
                  {activeRoute.estimated_fuel_liters}L (₹{activeRoute.estimated_fuel_cost.toLocaleString()})
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1">
                  <Navigation className="h-3.5 w-3.5 text-emerald-400" /> Tolls ({activeRoute.toll_plaza_count} Est.)
                </span>
                <span>₹{activeRoute.estimated_toll_cost.toLocaleString()}</span>
              </div>
            </div>

            <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 px-3 py-2 text-cyan-300 font-semibold">
              Decision: {activeContainer.decision ?? activeContainer.logistics_action_recommendation}
            </div>
          </div>
        </div>
      </div>

      {/* BOTTOM ROUTE COMPARISON */}
      <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Baseline vs. Selected / Recommended Route Comparison
            </h2>
            <p className="text-xs text-slate-400">
              Road Routing: {activeRoute.route_geometry_source ?? "OpenStreetMap"} • 4.0h Spoilage
              Safety Margin Enforced
            </p>
          </div>
          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-300">
            {activeContainer.decision ?? "EVALUATED"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-[#1E3252] bg-[#111F36] p-4 text-xs space-y-2">
            <div className="flex items-center justify-between font-semibold text-slate-200">
              <span>Baseline: {baselineRoute?.destination_city ?? "—"}</span>
              <span className={baselineRoute?.is_route_feasible ? "text-emerald-400" : "text-rose-400"}>
                {baselineRoute?.is_route_feasible ? "FEASIBLE" : "INFEASIBLE"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-slate-300">
              <div>Transit: {(baselineRoute?.road_duration_hours ?? baselineRoute?.transit_hours ?? 0).toFixed(1)}h (+{baselineRoute?.traffic_delay_hours ?? 0}h)</div>
              <div>Transport Cost: ₹{baselineRoute?.estimated_transport_cost.toLocaleString() ?? "—"}</div>
              <div>Fuel / Tolls (Est.): ₹{baselineRoute?.estimated_fuel_cost.toLocaleString() ?? "—"} / ₹{baselineRoute?.estimated_toll_cost.toLocaleString() ?? "—"}</div>
              <div>Net Revenue: ₹{baselineRoute?.estimated_net_revenue.toLocaleString() ?? "—"}</div>
            </div>
          </div>

          <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/20 p-4 text-xs space-y-2">
            <div className="flex items-center justify-between font-semibold text-cyan-200">
              <span>Selected Market: {activeRoute.destination_city}</span>
              <span className={activeRoute.is_route_feasible ? "text-emerald-400" : "text-rose-400"}>
                {activeRoute.is_route_feasible ? "FEASIBLE" : "INFEASIBLE"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-slate-200">
              <div>Transit: {(activeRoute.road_duration_hours ?? activeRoute.transit_hours).toFixed(1)}h (+{activeRoute.traffic_delay_hours}h)</div>
              <div>Transport Cost: ₹{activeRoute.estimated_transport_cost.toLocaleString()}</div>
              <div>Fuel / Tolls (Est.): ₹{activeRoute.estimated_fuel_cost.toLocaleString()} / ₹{activeRoute.estimated_toll_cost.toLocaleString()}</div>
              <div className="font-semibold text-emerald-300">
                Net Benefit: ₹{activeRoute.estimated_net_benefit.toLocaleString()}
              </div>
            </div>
          </div>
        </div>

        {(showRerouteRationale || activeContainer.rationale) && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3.5 text-xs text-emerald-200">
            <strong>Decision Rationale:</strong> {activeContainer.rationale}
          </div>
        )}
      </div>
    </div>
  );
}
