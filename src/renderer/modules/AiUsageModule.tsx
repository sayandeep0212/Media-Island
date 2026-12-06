import React, { useEffect, useState } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { computeQuotaView } from "../../shared/ai-quota";

function fmtTokens(n: number): string {
  if (n > 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n > 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

export const AiUsageModule: React.FC<{ settings: any }> = ({ settings }) => {
  const [summary, setSummary] = useState<any>(null);
  const [quota, setQuota] = useState<any>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    window.island.aiUsageGet(false).then(setSummary);
    window.island.assistantGetQuota().then(setQuota);
    const unsub = window.island.on("assistant:quota-changed", setQuota);
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      unsub();
      window.clearInterval(tick);
    };
  }, []);

  if (!summary) return null;

  const budget = summary.monthlyBudgetUsd || settings?.aiMonthlyBudgetUsd || 50;
  const pctBudget = Math.min(100, Math.round((summary.monthCostUsd / budget) * 100));
  const maxHour = Math.max(1, ...(summary.hourlyActivity || []));

  const groqView = computeQuotaView(quota?.groq, "Groq", nowMs);
  const geminiView = computeQuotaView(quota?.gemini, "Gemini", nowMs);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
      {/* Live Groq & Gemini API Quota Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {[groqView, geminiView].map((q) => (
          <div
            key={q.label}
            className="card"
            style={{
              padding: "8px 10px",
              display: "flex",
              flexDirection: "column",
              gap: 4,
              borderColor: q.isLimited ? "rgba(244,63,94,0.45)" : undefined,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>
                {q.label}{" "}
                {q.model && (
                  <span style={{ fontSize: 10, fontWeight: 500, color: "var(--muted)" }}>
                    · {q.model.split("/").pop()}
                  </span>
                )}
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: !q.configured
                    ? "var(--muted)"
                    : q.isLimited
                    ? "#fb7185"
                    : "var(--accent)",
                }}
              >
                {q.configured ? `${q.remainingPct}% left (${q.usedPct}% used)` : "No Key"}
              </span>
            </div>

            <div style={{ height: 5, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
              <div
                style={{
                  width: `${q.configured ? q.remainingPct : 0}%`,
                  height: "100%",
                  background: q.isLimited ? "#f43f5e" : "var(--accent)",
                  transition: "width 200ms ease",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--muted)", gap: 8 }}>
              <span>
                {q.reqText}
                {q.tokText ? ` · ${q.tokText}` : ""}
              </span>
              <span style={{ whiteSpace: "nowrap" }}>{q.resetText}</span>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
        <div className="card">
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>Today (Est.)</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
            ${summary.todayCostUsd.toFixed(2)}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
            {fmtTokens(summary.todayTokens)} tokens
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>This Month</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
            ${summary.monthCostUsd.toFixed(2)}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
            {pctBudget}% of ${budget} budget
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--muted)" }}>
            <span>Local + API Quota</span>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 22, height: 22 }}
              disabled={refreshing}
              title="Refresh Codex, Claude, Groq & Gemini quota"
              onClick={async () => {
                setRefreshing(true);
                try {
                  const [s, q] = await Promise.all([
                    window.island.aiUsageGet(true),
                    window.island.assistantRefreshQuota(),
                  ]);
                  setSummary(s);
                  setQuota(q);
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              <RefreshCw size={11} />
            </button>
          </div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{summary.sessionsCount}</div>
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
          <div style={{ display: "flex", alignItems: "flex-end", gap: 2.5, flex: 1, minHeight: 58 }}>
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
