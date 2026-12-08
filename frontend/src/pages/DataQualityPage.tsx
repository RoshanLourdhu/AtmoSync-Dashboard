import { CheckCircle2, Download, FileCode2, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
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
import { KpiCard } from "../components/KpiCard";
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SnowflakePendingBanner,
} from "../components/StatusStates";
import type { DataQualityArtifactsResponse, DataQualityOverview } from "../types/api";

export function DataQualityPage() {
  const [dq, setDq] = useState<DataQualityOverview | null>(null);
  const [artifacts, setArtifacts] = useState<DataQualityArtifactsResponse | null>(null);
  const [isPreview, setIsPreview] = useState(false);
  const [previewReason, setPreviewReason] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiWithFallback.getDataQuality(),
      apiWithFallback.getDataQualityArtifacts(),
    ])
      .then(([dqRes, artRes]) => {
        setDq(dqRes.data);
        setArtifacts(artRes.data);
        setIsPreview(dqRes.isPreview || artRes.isPreview);
        setPreviewReason(dqRes.reason || artRes.reason);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} />;
  if (!dq) return <EmptyState />;

  const jsonReport = artifacts?.json_report;
  const yamlVal = artifacts?.yaml_config_validation;
  const schemaVal = artifacts?.schema_validation;
  const invalidTotal =
    (dq.fail_count ?? 0) +
    (jsonReport?.invalid_timestamps ?? 0) +
    (jsonReport?.invalid_humidity_records ?? 0) +
    (jsonReport?.invalid_temperature_records ?? 0) +
    (jsonReport?.invalid_vibration_records ?? 0);

  const handleDownloadReport = () => {
    if (!jsonReport) return;
    const blob = new Blob([JSON.stringify(jsonReport, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "data_quality_report.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {isPreview && <SnowflakePendingBanner reason={previewReason} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Data Quality &amp; Validation
          </h2>
          <p className="text-xs text-slate-400">
            Telemetry quality profiling, 7-field schema validation, dashboard configuration checks,
            and quality reports.
          </p>
        </div>
        {jsonReport && (
          <button
            type="button"
            onClick={handleDownloadReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25"
          >
            <Download className="h-3.5 w-3.5" /> Download JSON Report
          </button>
        )}
      </div>

      {/* 1-5: Core Data Quality KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          title="Total Records Processed"
          value={dq.total_events}
          subtitle="All monitored telemetry events"
          accent="cyan"
        />
        <KpiCard
          title="Valid Records (PASS)"
          value={dq.pass_count}
          subtitle={`${dq.pass_rate_pct}% pass rate`}
          accent="emerald"
        />
        <KpiCard
          title="Invalid / Warning Records"
          value={`${dq.fail_count} / ${dq.warning_count}`}
          subtitle={`Report anomalies: ${invalidTotal}`}
          accent="amber"
        />
        <KpiCard
          title="Missing-Value Checks"
          value={jsonReport?.missing_values ?? 0}
          subtitle="Canonical 7-field check"
          accent="cyan"
        />
        <KpiCard
          title="Duplicate / Temp Anomalies"
          value={`${dq.duplicate_events} / ${dq.temp_anomalies}`}
          subtitle={`${dq.vibration_alerts} vibration alert(s)`}
          accent="rose"
        />
      </div>

      {/* 6-8: JSON Schema Validation, Issue Summaries & YAML Dashboard Config Validation */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* JSON Schema Validation */}
        <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              JSON Schema Validation
            </h3>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
              {schemaVal?.status ?? "UNAVAILABLE"}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            {schemaVal?.schema_name ?? "Canonical 7-Field Sensor Event Schema"}
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {(schemaVal?.required_fields ?? []).map((field) => (
              <span
                key={field}
                className="rounded-md border border-[#1E3252] bg-[#111F36] px-2 py-0.5 text-[11px] font-mono text-cyan-300"
              >
                {field}
              </span>
            ))}
          </div>
        </div>

        {/* Data Quality Issue Summaries & Outliers */}
        <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Quality Issue &amp; Outlier Summary
            </h3>
            {jsonReport?.quality_score !== undefined && (
              <span className="text-xs font-semibold text-cyan-300">
                Score: {jsonReport.quality_score}%
              </span>
            )}
          </div>
          {jsonReport ? (
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
              <div>Duplicate Records: {jsonReport.duplicate_records ?? 0}</div>
              <div>Invalid Timestamps: {jsonReport.invalid_timestamps ?? 0}</div>
              <div>Invalid Humidity: {jsonReport.invalid_humidity_records ?? 0}</div>
              <div>Invalid Numeric: {jsonReport.invalid_numeric_values ?? 0}</div>
              <div>Temp Outliers: {jsonReport.outliers?.temperature ?? 0}</div>
              <div>Humidity Outliers: {jsonReport.outliers?.humidity ?? 0}</div>
              <div>Vibration Outliers: {jsonReport.outliers?.vibration ?? 0}</div>
              <div>Status: {jsonReport.validation_status ?? "Completed"}</div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              Local JSON quality report unavailable ({artifacts?.json_report_error ?? "not found"}).
            </div>
          )}
        </div>

        {/* YAML Dashboard Configuration Validation */}
        <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <CheckCircle2 className="h-4 w-4 text-cyan-400" />
              YAML Config Validation
            </h3>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                yamlVal?.status === "Passed"
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/15 text-rose-300"
              }`}
            >
              {yamlVal?.status ?? "Unavailable"}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {yamlVal?.config_path ?? "dashboard/dashboards/datasets_and_charts.yaml"}
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
            <div>
              Datasets: {yamlVal?.summary.validated_datasets ?? 0}/
              {yamlVal?.summary.total_datasets ?? 0}
            </div>
            <div>
              Metrics: {yamlVal?.summary.validated_metrics ?? 0}/
              {yamlVal?.summary.total_metrics ?? 0}
            </div>
            <div>
              Charts: {yamlVal?.summary.validated_charts ?? 0}/
              {yamlVal?.summary.total_charts ?? 0}
            </div>
            <div>
              Filters: {yamlVal?.summary.validated_filters ?? 0}/
              {yamlVal?.summary.total_filters ?? 0}
            </div>
          </div>
          {yamlVal && yamlVal.errors.length > 0 && (
            <div className="rounded bg-rose-950/40 p-2 text-[11px] text-rose-300">
              {yamlVal.errors.join("; ")}
            </div>
          )}
        </div>
      </div>

      {/* 9: Data Quality Trend */}
      {dq.quality_trend && dq.quality_trend.length > 0 && (
        <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Data Quality Trend</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dq.quality_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E3252" />
                <XAxis dataKey="bucket" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: "#0C1729", borderColor: "#1E3252" }} />
                <Legend />
                <Bar dataKey="pass_count" name="Valid (PASS)" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="issue_count" name="Warnings / Failures" fill="#f59e0b" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* 10: JSON Quality Report Inspection */}
      {jsonReport && (
        <div className="rounded-xl border border-[#1E3252] bg-[#0C1729] p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <FileCode2 className="h-4 w-4 text-cyan-400" />
            <span>Quality Report Details</span>
          </div>
          <pre className="max-h-56 overflow-auto rounded-lg border border-[#1E3252] bg-[#071121] p-3 text-xs text-cyan-200">
            {JSON.stringify(jsonReport, null, 2)}
          </pre>
        </div>
      )}

      {/* 10: Recent Validation Results */}
      <div className="overflow-x-auto rounded-xl border border-[#1E3252] bg-[#0C1729] p-5">
        <h3 className="mb-3 text-sm font-semibold text-white">Recent Validation Results</h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#1E3252] text-slate-400">
            <tr>
              <th className="py-2 pr-4">Container</th>
              <th className="py-2 pr-4">Commodity</th>
              <th className="py-2 pr-4">Recorded At</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Issue Reasons</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1E3252]/60">
            {dq.recent_records.map((rec, idx) => {
              const status = String(rec.quality_status ?? "").toUpperCase();
              const statusCls =
                status === "PASS"
                  ? "text-emerald-300"
                  : status === "WARNING"
                  ? "text-amber-300"
                  : "text-rose-300";
              return (
                <tr key={idx} className="hover:bg-[#111F36]/60">
                  <td className="py-2 pr-4 font-semibold text-white">
                    {String(rec.container_id ?? "")}
                  </td>
                  <td className="py-2 pr-4 text-slate-300">{String(rec.commodity ?? "")}</td>
                  <td className="py-2 pr-4 text-slate-300">{String(rec.recorded_at ?? "")}</td>
                  <td className={`py-2 pr-4 font-semibold ${statusCls}`}>{status}</td>
                  <td className="py-2 pr-4 text-slate-400">
                    {String(rec.quality_issue_reasons || "None")}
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
