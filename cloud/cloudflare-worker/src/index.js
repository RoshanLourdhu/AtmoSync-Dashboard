import { executeSnowflakeSql, ingestSimulatedBatch } from "./snowflakeSqlApi.js";

function isTriggerAuthorized(request, env) {
  const configuredToken = String(env.WORKER_TRIGGER_TOKEN || "").trim();
  if (!configuredToken) {
    return true;
  }
  const authHeader = request.headers.get("Authorization") || "";
  return authHeader === `Bearer ${configuredToken}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health" && request.method === "GET") {
      try {
        const result = await executeSnowflakeSql(
          env,
          "SELECT CURRENT_USER(), CURRENT_ROLE(), CURRENT_WAREHOUSE(), CURRENT_DATABASE()"
        );
        return Response.json({
          status: "ok",
          snowflake_authenticated: true,
          context: result?.data?.[0] ?? null,
        });
      } catch (err) {
        return Response.json(
          {
            status: "error",
            snowflake_authenticated: false,
            detail: err instanceof Error ? err.message : "Authentication failed",
          },
          { status: 500 }
        );
      }
    }

    if (url.pathname === "/trigger" && request.method === "POST") {
      if (!isTriggerAuthorized(request, env)) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
      }
      try {
        const summary = await ingestSimulatedBatch(env);
        console.log(
          `[manual-trigger] inserted=${summary.inserted} containers=${summary.containers.join(",")} handle=${summary.statementHandle}`
        );
        return Response.json({ status: "ok", ...summary });
      } catch (err) {
        console.error(
          `[manual-trigger] failed: ${err instanceof Error ? err.message : "unknown error"}`
        );
        return Response.json(
          {
            status: "error",
            detail: err instanceof Error ? err.message : "Ingestion failed",
          },
          { status: 500 }
        );
      }
    }

    return Response.json({
      service: "atmosync-telemetry-worker",
      mode: "scheduled-simulated-telemetry",
      endpoints: ["GET /health", "POST /trigger"],
    });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      ingestSimulatedBatch(env)
        .then((summary) => {
          console.log(
            `[cron:${event.cron}] inserted=${summary.inserted} containers=${summary.containers.join(",")} handle=${summary.statementHandle}`
          );
        })
        .catch((err) => {
          console.error(
            `[cron:${event.cron}] failed: ${err instanceof Error ? err.message : "unknown error"}`
          );
          throw err;
        })
    );
  },
};
