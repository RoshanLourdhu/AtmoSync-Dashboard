export type LonLat = [number, number];

export interface PolylineSegment {
  start: LonLat;
  end: LonLat;
  lengthKm: number;
  cumulativeStartKm: number;
  cumulativeEndKm: number;
  bearingDeg: number;
}

export interface PolylineMetrics {
  points: LonLat[];
  segments: PolylineSegment[];
  totalDistanceKm: number;
}

export interface NavigationSample {
  coord: LonLat;
  bearingDeg: number;
  distanceCoveredKm: number;
  distanceRemainingKm: number;
  totalDistanceKm: number;
  progress: number;
  arrived: boolean;
}

export function haversineKm(a: LonLat, b: LonLat): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371.0;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function computeBearingDeg(start: LonLat, end: LonLat): number {
  const dLon = ((end[0] - start[0]) * Math.PI) / 180;
  const lat1 = (start[1] * Math.PI) / 180;
  const lat2 = (end[1] * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function buildPolylineMetrics(points: LonLat[]): PolylineMetrics {
  if (points.length < 2) {
    return { points, segments: [], totalDistanceKm: 0 };
  }
  const segments: PolylineSegment[] = [];
  let cumulative = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const lengthKm = Math.max(0.01, haversineKm(start, end));
    segments.push({
      start,
      end,
      lengthKm,
      cumulativeStartKm: cumulative,
      cumulativeEndKm: cumulative + lengthKm,
      bearingDeg: computeBearingDeg(start, end),
    });
    cumulative += lengthKm;
  }
  return { points, segments, totalDistanceKm: cumulative };
}

export function samplePolylineAtProgress(
  metrics: PolylineMetrics,
  rawProgress: number,
  displayTotalDistanceKm?: number
): NavigationSample {
  const p = Math.max(0, Math.min(1, rawProgress));
  if (metrics.segments.length === 0 || metrics.totalDistanceKm <= 0) {
    const pt = metrics.points[0] ?? [77.8253, 12.7409];
    const total = displayTotalDistanceKm ?? 0;
    return {
      coord: pt,
      bearingDeg: 90,
      distanceCoveredKm: total * p,
      distanceRemainingKm: total * (1 - p),
      totalDistanceKm: total,
      progress: p,
      arrived: p >= 1,
    };
  }

  const targetDist = p * metrics.totalDistanceKm;
  const seg =
    metrics.segments.find((s) => targetDist <= s.cumulativeEndKm) ??
    metrics.segments[metrics.segments.length - 1];
  const segOffset = Math.max(0, targetDist - seg.cumulativeStartKm);
  const t = Math.min(1, segOffset / seg.lengthKm);

  const coord: LonLat = [
    seg.start[0] + (seg.end[0] - seg.start[0]) * t,
    seg.start[1] + (seg.end[1] - seg.start[1]) * t,
  ];
  const total = displayTotalDistanceKm && displayTotalDistanceKm > 0 ? displayTotalDistanceKm : metrics.totalDistanceKm;

  return {
    coord,
    bearingDeg: seg.bearingDeg,
    distanceCoveredKm: Number((total * p).toFixed(1)),
    distanceRemainingKm: Number(Math.max(0, total * (1 - p)).toFixed(1)),
    totalDistanceKm: Number(total.toFixed(1)),
    progress: p,
    arrived: p >= 1,
  };
}

// 180x simulated time compression: 60 km/h real speed advances ~3 km/s in demo view
const SIMULATED_TIME_COMPRESSION = 180;

export function advanceProgressDeterministic(
  currentProgress: number,
  deltaSeconds: number,
  simulatedSpeedKmh: number,
  speedMultiplier: number,
  routeDistanceKm: number,
  direction: 1 | -1 = 1
): number {
  if (routeDistanceKm <= 0 || deltaSeconds <= 0) return currentProgress;
  const simHours = (deltaSeconds * SIMULATED_TIME_COMPRESSION * speedMultiplier) / 3600;
  const deltaProgress = ((simulatedSpeedKmh * simHours) / routeDistanceKm) * direction;
  return Math.max(0, Math.min(1, currentProgress + deltaProgress));
}

export interface TurnStepInput {
  instruction: string;
  maneuver_type: string;
  modifier: string;
  road_name: string;
  distance_m: number;
  duration_s: number;
  cumulative_distance_km: number;
}

export interface TurnGuidance {
  currentRoadName: string;
  nextInstruction: string;
  nextModifier: string;
  nextType: string;
  distanceToNextTurnKm: number;
  distanceToNextTurnLabel: string;
  upcomingTurns: TurnStepInput[];
}

export function formatTurnDistance(km: number): string {
  if (km < 1) {
    return `${Math.max(10, Math.round(km * 1000))} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function getActiveTurnGuidance(
  steps: TurnStepInput[] | undefined,
  distanceCoveredKm: number,
  totalDistanceKm: number
): TurnGuidance {
  if (!steps || steps.length === 0) {
    return {
      currentRoadName: "Highway Corridor",
      nextInstruction: "Continue along route",
      nextModifier: "straight",
      nextType: "continue",
      distanceToNextTurnKm: Math.max(0, totalDistanceKm - distanceCoveredKm),
      distanceToNextTurnLabel: formatTurnDistance(Math.max(0, totalDistanceKm - distanceCoveredKm)),
      upcomingTurns: [],
    };
  }

  let currentIdx = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].cumulative_distance_km <= distanceCoveredKm) {
      currentIdx = i;
    } else {
      break;
    }
  }

  const nextIdx = Math.min(steps.length - 1, currentIdx + 1);
  const currentStep = steps[currentIdx];
  const nextStep = steps[nextIdx];
  const distToNext = Math.max(0, nextStep.cumulative_distance_km - distanceCoveredKm);

  return {
    currentRoadName: currentStep.road_name || nextStep.road_name || "Corridor Road",
    nextInstruction: nextStep.instruction,
    nextModifier: nextStep.modifier || "straight",
    nextType: nextStep.maneuver_type || "turn",
    distanceToNextTurnKm: Number(distToNext.toFixed(2)),
    distanceToNextTurnLabel: formatTurnDistance(distToNext),
    upcomingTurns: steps.slice(nextIdx, nextIdx + 3),
  };
}
