import React, { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

function fmtHm(sec: number): string {
  const m = Math.round(sec / 60);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
}

export const ScreenTimeModule: React.FC<{ settings: any }> = ({ settings }) => {
  const [summary, setSummary] = useState<any>(null);

  useEffect(() => {
    window.island.screentimeGet().then(setSummary);
    return window.island.on("screentime:changed", setSummary);
  }, []);

  if (!summary) return null;

  const maxDaySec = Math.max(
    1800,
    ...(summary.sevenDaySeries || []).map((d: any) => d.seconds || 0)
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, height: "100%" }}>
      <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11.5, color: "var(--muted)" }}>Today Active</span>
            <span
              style={{
                fontSize: 10.5,
                padding: "2px 7px",
                borderRadius: 99,
                background: summary.overLimit ? "rgba(244,63,94,0.2)" : "var(--accent-soft)",
                color: summary.overLimit ? "#fb7185" : "var(--accent)",
              }}
            >
              Limit: {fmtHm(summary.limitSec)}
            </span>
          </div>
          <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>
            {fmtHm(summary.todayTotalSec)}
          </div>
        </div>

        {/* 7-DAY BAR CHART */}
        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 84, marginTop: 10 }}>
          {(summary.sevenDaySeries || []).map((d: any) => {
            const pct = Math.max(8, Math.round((d.seconds / maxDaySec) * 100));
            return (
              <div
                key={d.dateKey}
                style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }}
              >
                <div
                  title={`${d.label}: ${fmtHm(d.seconds)}`}
                  style={{
                    width: "100%",
                    height: `${pct}%`,
                    background: "var(--accent)",
                    borderRadius: 5,
                    opacity: d.seconds > 0 ? 0.9 : 0.2,
                  }}
                />
                <span style={{ fontSize: 9.5, color: "var(--muted)" }}>{d.label}</span>
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          <button
            type="button"
            className="pill-btn"
            onClick={() =>
              window.island.updateSettings({ screenTimePaused: !settings?.screenTimePaused })
            }
          >
            {settings?.screenTimePaused ? <Play size={11} /> : <Pause size={11} />}
            <span>{settings?.screenTimePaused ? "Resume" : "Pause"}</span>
          </button>
          <button
            type="button"
            className="pill-btn"
            onClick={() => window.island.screentimeResetToday().then(setSummary)}
          >
            <RotateCcw size={11} /> Reset Today
          </button>
        </div>
      </div>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto" }}>
        <div style={{ fontSize: 12, fontWeight: 600 }}>Most Used Apps</div>
        {summary.topApps.length === 0 ? (
          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
            Tracks active desktop apps only while unlocked and not idle.
          </div>
        ) : (
          summary.topApps.map((a: any) => (
            <div key={a.app} style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                <span>{a.app}</span>
                <span style={{ color: "var(--muted)" }}>
                  {fmtHm(a.seconds)} ({a.pct}%)
                </span>
              </div>
              <div style={{ height: 5, background: "rgba(255,255,255,0.08)", borderRadius: 99 }}>
                <div
                  style={{
                    height: "100%",
                    width: `${a.pct}%`,
                    background: "var(--accent)",
                    borderRadius: 99,
                  }}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default ScreenTimeModule;
