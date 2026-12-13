import { mintSnowflakeJwt } from "./snowflakeJwt.js";

const REQUIRED_SEVEN_FIELDS = [
  "container_id",
  "shipment_id",
  "commodity",
  "temperature",
  "humidity",
  "vibration",
  "timestamp",
];

const ISO_8601_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function validateSevenFieldEvent(ev) {
  if (!ev || typeof ev !== "object" || Array.isArray(ev)) {
    throw new Error("Sensor event must be a JSON object.");
  }
  const keys = Object.keys(ev);
  if (keys.length !== REQUIRED_SEVEN_FIELDS.length) {
    throw new Error("Sensor event must contain strictly the 7 canonical fields.");
  }
  for (const field of REQUIRED_SEVEN_FIELDS) {
    if (!(field in ev)) {
      throw new Error(`Missing required field: ${field}`);
    }
  }
  for (const strField of ["container_id", "shipment_id", "commodity"]) {
    if (typeof ev[strField] !== "string" || !ev[strField].trim()) {
      throw new Error(`${strField} must be a non-empty string.`);
    }
  }
  if (typeof ev.temperature !== "number" || !Number.isFinite(ev.temperature)) {
    throw new Error("temperature must be a finite number.");
  }
  if (
    typeof ev.humidity !== "number" ||
    !Number.isFinite(ev.humidity) ||
    ev.humidity < 0 ||
    ev.humidity > 100
  ) {
    throw new Error("humidity must be between 0 and 100.");
  }
  if (
    typeof ev.vibration !== "number" ||
    !Number.isFinite(ev.vibration) ||
    ev.vibration < 0
  ) {
    throw new Error("vibration must be >= 0.");
  }
  if (typeof ev.timestamp !== "string" || !ISO_8601_RE.test(ev.timestamp)) {
    throw new Error("timestamp must be a valid ISO 8601 date-time.");
  }
}

export function buildInsertSensorReadingsStatement(
  events,
  sourceLabel = "cloud-scheduled-batch"
) {
  if (!Array.isArray(events) || events.length === 0) {
    throw new Error("At least one event is required for insertion.");
  }

  const seen = new Set();
  const selects = [];
  const bindings = {};
  let idx = 1;

  for (const ev of events) {
    validateSevenFieldEvent(ev);
    const dedupKey = `${ev.container_id}|${ev.timestamp}`;
    if (seen.has(dedupKey)) {
      throw new Error(`Duplicate container_id/timestamp in batch: ${dedupKey}`);
    }
    seen.add(dedupKey);

    const pPayload = String(idx++);
    const pTopic = String(idx++);
    bindings[pPayload] = { type: "TEXT", value: JSON.stringify(ev) };
    bindings[pTopic] = { type: "TEXT", value: sourceLabel };
    selects.push("SELECT PARSE_JSON(?), ?, 0, NULL");
  }

  const statement = `INSERT INTO ATMOSYNC_DB.RAW.SENSOR_READINGS (EVENT_PAYLOAD, KAFKA_TOPIC, KAFKA_PARTITION, KAFKA_OFFSET)\n${selects.join("\nUNION ALL\n")}`;
  return { statement, bindings };
}

export async function executeSnowflakeSql(
  env,
  statement,
  fetchImpl = fetch,
  bindings = undefined,
  maxRetries = 2
) {
  const account = String(env.SNOWFLAKE_ACCOUNT || "").trim().toLowerCase();
  if (!account) {
    throw new Error("SNOWFLAKE_ACCOUNT is required.");
  }
  const url = `https://${account}.snowflakecomputing.com/api/v2/statements`;

  const bodyObj = {
    statement,
    timeout: 30,
    database: env.SNOWFLAKE_DATABASE || "ATMOSYNC_DB",
    schema: env.SNOWFLAKE_SCHEMA || "RAW",
    warehouse: env.SNOWFLAKE_WAREHOUSE || "ATMOSYNC_WH",
    role: env.SNOWFLAKE_ROLE || "ATMOSYNC_INGEST_ROLE",
  };
  if (bindings && Object.keys(bindings).length > 0) {
    bodyObj.bindings = bindings;
  }

  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const jwt = await mintSnowflakeJwt(env);
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jwt}`,
        "X-Snowflake-Authorization-Token-Type": "KEYPAIR_JWT",
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "atmosync-telemetry-worker/1.0",
      },
      body: JSON.stringify(bodyObj),
    });

    if (res.ok) {
      return res.json();
    }

    const errText = await res.text().catch(() => "");
    lastError = new Error(
      `Snowflake SQL API error (${res.status}): ${errText.slice(0, 200)}`
    );
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt === maxRetries) {
      throw lastError;
    }
    await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
  }

  throw lastError;
}

export async function ingestSimulatedBatch(env, fetchImpl = fetch) {
  const events = generateBatchWithSafeTimestamp();
  const { statement, bindings } = buildInsertSensorReadingsStatement(
    events,
    "cloud-scheduled-batch"
  );
  const res = await executeSnowflakeSql(env, statement, fetchImpl, bindings);
  return {
    inserted: events.length,
    source: "cloud-scheduled-batch",
    containers: events.map((e) => e.container_id),
    timestamp: events[0].timestamp,
    statementHandle: res?.statementHandle || null,
  };
}

import { generateSimulatedBatch } from "./simulator.js";

function generateBatchWithSafeTimestamp() {
  return generateSimulatedBatch(new Date().toISOString());
}
