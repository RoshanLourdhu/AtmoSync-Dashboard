import { motion } from "framer-motion";
import type { ReactNode } from "react";

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  accent?: "cyan" | "emerald" | "amber" | "rose";
  icon?: ReactNode;
}

const ACCENTS = {
  cyan: "border-cyan-500/30 text-cyan-400",
  emerald: "border-emerald-500/30 text-emerald-400",
  amber: "border-amber-500/30 text-amber-400",
  rose: "border-rose-500/30 text-rose-400",
};

export function KpiCard({ title, value, subtitle, accent = "cyan", icon }: KpiCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={`rounded-xl border bg-[#111F36] p-4 shadow-lg shadow-slate-950/40 ${ACCENTS[accent]}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {title}
        </span>
        {icon && <span className="opacity-80">{icon}</span>}
      </div>
      <div className="mt-2 text-2xl font-bold text-white">{value}</div>
      {subtitle && <div className="mt-1 text-xs text-slate-400">{subtitle}</div>}
    </motion.div>
  );
}
