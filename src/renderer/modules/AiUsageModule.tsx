import React, { useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";

function fmtTokens(n: number): string {
  if (n > 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n > 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

export const AiUsageModule: React.FC<{ settings: any }> = ({ settings }) => {
  const [summary, setSummary] = useState<any>(null);

  useEffect(() => {
    window.island.aiUsageGet(false).then(setSummary);
  }, []);

  if (!summary) return null;

  const budget = summary.monthlyBudgetUsd || settings?.aiMonthlyBudgetUsd || 50;
  const pctBudget = Math.min(100, Math.round((summary.monthCostUsd / budget) * 100));
  const maxHour = Math.max(1, ...(summary.hourlyActivity || []));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
        <div className="card">
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>Today (Est.)</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            ${summary.todayCostUsd.toFixed(2)}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
            {fmtTokens(summary.todayTokens)} tokens
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>This Month</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            ${summary.monthCostUsd.toFixed(2)}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
            {pctBudget}% of ${budget} budget
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--muted)" }}>
            <span>Local Sessions</span>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              onClick={() => window.island.aiUsageGet(true).then(setSummary)}
            >
              <RefreshCw size={11} />
            </button>
          </div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{summary.sessionsCount}</div>
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
            {[
              summary.sourcesFound?.codex ? "Codex CLI" : "",
              summary.sourcesFound?.claude ? "Claude Code" : "",
            ]
              .filter(Boolean)
              .join(" + ") || "No local logs found"}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 8, flex: 1, minHeight: 0 }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600 }}>24h Coding Activity</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 2.5, flex: 1, minHeight: 75 }}>
            {(summary.hourlyActivity || []).map((val: number, hr: number) => (
              <div
                key={hr}
                title={`${hr}:00 — ${val} events`}
                style={{
                  flex: 1,
                  height: `${Math.max(8, Math.round((val / maxHour) * 100))}%`,
                  background: val > 0 ? "var(--accent)" : "rgba(255,255,255,0.08)",
                  borderRadius: 3,
                }}
              />
            ))}
          </div>
        </div>

        <div className="card" style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 5 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, display: "flex", alignItems: "center", gap: 5 }}>
            <Sparkles size={12} color="var(--accent)" /> By Model (Read-Only Local Logs)
          </div>
          {(summary.byModel || []).length === 0 ? (
            <div style={{ fontSize: 11, color: "var(--muted)" }}>
              No Codex (~/.codex/sessions) or Claude (~/.claude/projects) usage logs yet.
            </div>
          ) : (
            summary.byModel.map((m: any) => (
              <div
                key={m.model}
                style={{ display: "flex", justifyContent: "space-between", fontSize: 11, padding: "2px 0" }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {m.model}
                </span>
                <span style={{ color: "var(--accent)", fontWeight: 600 }}>
                  ${m.costUsd.toFixed(2)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default AiUsageModule;
