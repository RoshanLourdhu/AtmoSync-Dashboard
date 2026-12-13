/**
 * Simulated cold-chain telemetry generator for Cloudflare Workers.
 * Mirrors sensor_simulator/simulator.py containers and physical ranges while
 * strictly emitting ONLY the canonical 7-field JSON contract.
 */

export const CONTAINERS = [
  {
    container_id: "C001",
    shipment_id: "SHIP-1001",
    commodity: "Avocados",
    tempTarget: 5.5,
    humidityBase: 85.0,
    vibrationBase: 0.15,
  },
  {
    container_id: "C002",
    shipment_id: "SHIP-1002",
    commodity: "Mangoes",
    tempTarget: 8.0,
    humidityBase: 78.0,
    vibrationBase: 0.12,
  },
  {
    container_id: "C003",
    shipment_id: "SHIP-1003",
    commodity: "Bananas",
    tempTarget: 13.0,
    humidityBase: 82.0,
    vibrationBase: 0.18,
  },
];

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function round2(val) {
  return Math.round(val * 100) / 100;
}

function round3(val) {
  return Math.round(val * 1000) / 1000;
}

export function generateSimulatedBatch(timestampIso = new Date().toISOString()) {
  return CONTAINERS.map((c) => {
    const roll = Math.random();
    let temp = c.tempTarget + randRange(-0.8, 0.9);
    let humidity = c.humidityBase + randRange(-2.5, 2.5);
    let vibration = c.vibrationBase + randRange(-0.04, 0.05);

    // Occasional simulated transport excursion (matches simulator.py weights)
    if (roll < 0.09) {
      temp += randRange(2.5, 4.2);
    } else if (roll < 0.15) {
      vibration = randRange(0.32, 0.52);
    }

    return {
      container_id: c.container_id,
      shipment_id: c.shipment_id,
      commodity: c.commodity,
      temperature: round2(clamp(temp, -5.0, 35.0)),
      humidity: round2(clamp(humidity, 0.0, 100.0)),
      vibration: round3(clamp(vibration, 0.0, 1.5)),
      timestamp: timestampIso,
    };
  });
}
