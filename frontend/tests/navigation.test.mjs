import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const __dirname = dirname(fileURLToPath(import.meta.url));
const navSource = readFileSync(
  resolve(__dirname, "../src/utils/navigation.ts"),
  "utf8"
);
const compiled = ts.transpileModule(navSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;

const modUrl = `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`;
const nav = await import(modUrl);

// 1. Bearing checks: North ~0, East ~90, South ~180
assert.ok(Math.abs(nav.computeBearingDeg([77.8, 12.7], [77.8, 13.7]) - 0) < 1);
assert.ok(Math.abs(nav.computeBearingDeg([77.8, 12.7], [78.8, 12.7]) - 90) < 1);
assert.ok(Math.abs(nav.computeBearingDeg([77.8, 13.7], [77.8, 12.7]) - 180) < 1);

// 2. Polyline interpolation & monotonic progress
const metrics = nav.buildPolylineMetrics([
  [77.8253, 12.7409],
  [78.2137, 12.5186],
  [80.2707, 13.0827],
]);
assert.ok(metrics.totalDistanceKm > 250);

const startSample = nav.samplePolylineAtProgress(metrics, 0, 314.5);
const midSample = nav.samplePolylineAtProgress(metrics, 0.5, 314.5);
const endSample = nav.samplePolylineAtProgress(metrics, 1, 314.5);

assert.equal(startSample.distanceCoveredKm, 0);
assert.equal(startSample.distanceRemainingKm, 314.5);
assert.ok(midSample.distanceRemainingKm < startSample.distanceRemainingKm);
assert.equal(endSample.arrived, true);
assert.equal(endSample.distanceRemainingKm, 0);

// 3. Deterministic speed scaling (2x advances twice as fast as 1x, bounded at 1.0, supports reverse)
const p1 = nav.advanceProgressDeterministic(0, 1, 60, 1, 300, 1);
const p2 = nav.advanceProgressDeterministic(0, 1, 60, 2, 300, 1);
assert.ok(Math.abs(p2 - p1 * 2) < 1e-9);
assert.equal(nav.advanceProgressDeterministic(0.999, 10, 60, 4, 300, 1), 1);
assert.ok(nav.advanceProgressDeterministic(0.5, 1, 60, 1, 300, -1) < 0.5);

// 4. Turn-by-turn guidance updates at road intersections
const steps = [
  { instruction: "Depart", maneuver_type: "depart", modifier: "left", road_name: "Hosur Rd", distance_m: 1000, duration_s: 60, cumulative_distance_km: 0 },
  { instruction: "Turn right onto NH48", maneuver_type: "turn", modifier: "right", road_name: "NH48", distance_m: 15000, duration_s: 900, cumulative_distance_km: 1.0 },
  { instruction: "Slight left onto Chennai Bypass", maneuver_type: "fork", modifier: "slight left", road_name: "Chennai Bypass", distance_m: 5000, duration_s: 300, cumulative_distance_km: 16.0 },
];
const g1 = nav.getActiveTurnGuidance(steps, 0.4, 21);
assert.equal(g1.nextInstruction, "Turn right onto NH48");
assert.equal(g1.distanceToNextTurnLabel, "600 m");
const g2 = nav.getActiveTurnGuidance(steps, 2.5, 21);
assert.equal(g2.currentRoadName, "NH48");
assert.equal(g2.nextInstruction, "Slight left onto Chennai Bypass");

console.log("FRONTEND_NAVIGATION_TESTS_PASSED");
