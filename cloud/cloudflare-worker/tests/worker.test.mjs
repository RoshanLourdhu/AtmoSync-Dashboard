import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  mintSnowflakeJwt,
  normalizeAccountLocator,
  pemToPkcs8Der,
  resetJwtCacheForTests,
} from "../src/snowflakeJwt.js";
import {
  buildInsertSensorReadingsStatement,
  executeSnowflakeSql,
  ingestSimulatedBatch,
  validateSevenFieldEvent,
} from "../src/snowflakeSqlApi.js";
import { generateSimulatedBatch } from "../src/simulator.js";
import worker from "../src/index.js";

async function generateEphemeralRsaPem() {
  const kp = await webcrypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );
  const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey("pkcs8", kp.privateKey));
  const spki = Buffer.from(await webcrypto.subtle.exportKey("spki", kp.publicKey));
  const fp = `SHA256:${Buffer.from(await webcrypto.subtle.digest("SHA-256", spki)).toString("base64")}`;
  const b64 = pkcs8.toString("base64").match(/.{1,64}/g).join("\n");
  const pem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
  return { pem, fp, publicKey: kp.publicKey };
}

test("normalizeAccountLocator strips region and uppercases", () => {
  assert.equal(normalizeAccountLocator("SJ37226.ap-southeast-7.aws"), "SJ37226");
});

test("pemToPkcs8Der rejects encrypted PKCS#8 with 10ms CPU explanation", () => {
  assert.throws(
    () =>
      pemToPkcs8Der(
        "-----BEGIN ENCRYPTED PRIVATE KEY-----\nMII...\n-----END ENCRYPTED PRIVATE KEY-----"
      ),
    /10 ms CPU limit/
  );
});

test("mintSnowflakeJwt signs valid RS256 JWT verifiable with public key", async () => {
  resetJwtCacheForTests();
  const { pem, fp, publicKey } = await generateEphemeralRsaPem();
  const env = {
    SNOWFLAKE_ACCOUNT: "SJ37226.ap-southeast-7.aws",
    SNOWFLAKE_USER: "ATMOSYNC_SVC_USER",
    SNOWFLAKE_PRIVATE_KEY: pem.replace(/\n/g, "\\n"),
    SNOWFLAKE_PUBLIC_KEY_FP: fp,
  };

  const timings = [];
  let jwt = "";
  for (let i = 0; i < 10; i++) {
    resetJwtCacheForTests();
    const t0 = performance.now();
    jwt = await mintSnowflakeJwt(env, 1700000000);
    timings.push(performance.now() - t0);
  }
  const avgMs = timings.reduce((a, b) => a + b, 0) / timings.length;
  const minMs = Math.min(...timings);
  const maxMs = Math.max(...timings);
  console.log(
    `JWT mint timing (10 uncached runs): min=${minMs.toFixed(3)}ms avg=${avgMs.toFixed(3)}ms max=${maxMs.toFixed(3)}ms`
  );

  const [hdrB64, payB64, sigB64] = jwt.split(".");
  const header = JSON.parse(Buffer.from(hdrB64, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(payB64, "base64url").toString("utf8"));
  assert.equal(header.alg, "RS256");
  assert.equal(payload.sub, "SJ37226.ATMOSYNC_SVC_USER");
  assert.equal(payload.iss, `SJ37226.ATMOSYNC_SVC_USER.${fp}`);
  assert.equal(payload.exp - payload.iat, 3540);

  const valid = await webcrypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    Buffer.from(sigB64, "base64url"),
    new TextEncoder().encode(`${hdrB64}.${payB64}`)
  );
  assert.equal(valid, true);
});

test("executeSnowflakeSql sends KEYPAIR_JWT headers to SQL API v2", async () => {
  resetJwtCacheForTests();
  const { pem, fp } = await generateEphemeralRsaPem();
  let capturedUrl = "";
  let capturedInit = null;
  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(JSON.stringify({ data: [["ATMOSYNC_SVC_USER"]] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const res = await executeSnowflakeSql(
    {
      SNOWFLAKE_ACCOUNT: "SJ37226.ap-southeast-7.aws",
      SNOWFLAKE_USER: "ATMOSYNC_SVC_USER",
      SNOWFLAKE_PRIVATE_KEY: pem,
      SNOWFLAKE_PUBLIC_KEY_FP: fp,
    },
    "SELECT CURRENT_USER()",
    mockFetch
  );

  assert.equal(
    capturedUrl,
    "https://sj37226.ap-southeast-7.aws.snowflakecomputing.com/api/v2/statements"
  );
  assert.equal(
    capturedInit.headers["X-Snowflake-Authorization-Token-Type"],
    "KEYPAIR_JWT"
  );
  assert.equal(capturedInit.headers["User-Agent"], "atmosync-telemetry-worker/1.0");
  assert.match(capturedInit.headers.Authorization, /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(res.data, [["ATMOSYNC_SVC_USER"]]);
});

test("validateSevenFieldEvent enforces exact 7-field contract", () => {
  validateSevenFieldEvent({
    container_id: "C001",
    shipment_id: "SHIP-1001",
    commodity: "Avocados",
    temperature: 5.5,
    humidity: 82.1,
    vibration: 0.12,
    timestamp: "2026-12-13T21:47:00Z",
  });
  assert.throws(() => validateSevenFieldEvent({ container_id: "C001" }), /7 canonical fields/);
});

test("generateSimulatedBatch emits 3 valid 7-field container events", () => {
  const batch = generateSimulatedBatch("2026-12-13T21:55:00Z");
  assert.equal(batch.length, 3);
  assert.deepEqual(
    batch.map((e) => e.container_id),
    ["C001", "C002", "C003"]
  );
  for (const ev of batch) {
    validateSevenFieldEvent(ev);
  }
});

test("buildInsertSensorReadingsStatement uses parameterized bindings and rejects duplicates", () => {
  const batch = generateSimulatedBatch("2026-12-13T21:55:00Z");
  const { statement, bindings } = buildInsertSensorReadingsStatement(
    batch,
    "cloud-scheduled-batch"
  );
  assert.match(statement, /INSERT INTO ATMOSYNC_DB\.RAW\.SENSOR_READINGS/);
  assert.equal(Object.keys(bindings).length, 6);
  assert.equal(bindings["2"].value, "cloud-scheduled-batch");

  assert.throws(
    () => buildInsertSensorReadingsStatement([batch[0], batch[0]]),
    /Duplicate container_id\/timestamp/
  );
});

test("executeSnowflakeSql retries bounded times on 503 and succeeds", async () => {
  resetJwtCacheForTests();
  const { pem, fp } = await generateEphemeralRsaPem();
  let calls = 0;
  const mockFetch = async () => {
    calls += 1;
    if (calls < 2) {
      return new Response("Service Unavailable", { status: 503 });
    }
    return new Response(JSON.stringify({ statementHandle: "stmt-123" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const res = await executeSnowflakeSql(
    {
      SNOWFLAKE_ACCOUNT: "SJ37226.ap-southeast-7.aws",
      SNOWFLAKE_USER: "ATMOSYNC_SVC_USER",
      SNOWFLAKE_PRIVATE_KEY: pem,
      SNOWFLAKE_PUBLIC_KEY_FP: fp,
    },
    "SELECT 1",
    mockFetch
  );
  assert.equal(calls, 2);
  assert.equal(res.statementHandle, "stmt-123");
});

test("worker /trigger enforces WORKER_TRIGGER_TOKEN when configured", async () => {
  const req = new Request("https://worker.example/trigger", { method: "POST" });
  const res = await worker.fetch(req, { WORKER_TRIGGER_TOKEN: "top-secret" });
  assert.equal(res.status, 401);
});
