import React, { useEffect, useState } from "react";
import { Droplets, Hourglass, Pause, Play, RotateCcw, SkipForward, Timer } from "lucide-react";

function fmtMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, "0");
  return `${String(m).padStart(2, "0")}:${rem}`;
}

export const TimersModule: React.FC<{ initial?: any }> = ({ initial }) => {
  const [snap, setSnap] = useState<any>(initial || null);

  useEffect(() => {
    window.island.timersGet().then(setSnap);
    return window.island.on("timers:changed", setSnap);
  }, []);

  if (!snap) return null;

  const act = (payload: Record<string, unknown>) =>
    window.island.timersAction(payload).then(setSnap);

  const tab = snap.selectedTab || "pomodoro";
  const pom = snap.pomodoro;
  const cd = snap.countdown;
  const sw = snap.stopwatch;
  const water = snap.water;

  const pomTotalSec =
    (pom.phase === "focus"
      ? pom.focusMinutes
      : pom.phase === "break"
      ? pom.breakMinutes
      : pom.longBreakMinutes) * 60;
  const pomPct = pomTotalSec > 0 ? (pom.remainingSec / pomTotalSec) * 100 : 100;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: 12, height: "100%" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {[
          { id: "pomodoro", label: "Pomodoro", icon: <Timer size={14} /> },
          { id: "countdown", label: "Countdown", icon: <Hourglass size={14} /> },
          { id: "stopwatch", label: "Stopwatch", icon: <RotateCcw size={14} /> },
          { id: "water", label: `Water ${water.glasses}/${water.goal}`, icon: <Droplets size={14} /> },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={`pill-btn ${tab === item.id ? "active" : ""}`}
            style={{ justifyContent: "flex-start", padding: "8px 10px", borderRadius: 10 }}
            onClick={() => act({ kind: item.id, action: "selectTab" })}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}

        {snap.completedBanner && (
          <div className="card" style={{ marginTop: "auto", fontSize: 10.5, padding: 8 }}>
            <div style={{ color: "var(--ok)", fontWeight: 600 }}>{snap.completedBanner}</div>
            <button
              type="button"
              className="pill-btn"
              style={{ marginTop: 4, fontSize: 10 }}
              onClick={() => act({ kind: tab, action: "dismissBanner" })}
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        {tab === "pomodoro" && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14, height: "100%" }}>
            <div style={{ position: "relative", width: 150, height: 150, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <svg width="150" height="150" viewBox="0 0 150 150">
                <circle cx="75" cy="75" r="64" stroke="rgba(255,255,255,0.08)" strokeWidth="7" fill="none" />
                <circle
                  cx="75"
                  cy="75"
                  r="64"
                  stroke="var(--accent)"
                  strokeWidth="7"
                  fill="none"
                  strokeDasharray={2 * Math.PI * 64}
                  strokeDashoffset={(2 * Math.PI * 64) * (1 - pomPct / 100)}
                  strokeLinecap="round"
                  transform="rotate(-90 75 75)"
                />
              </svg>
              <div style={{ position: "absolute", textAlign: "center" }}>
                <div style={{ fontSize: 10.5, color: "var(--muted)", textTransform: "uppercase" }}>
                  {pom.phase === "focus" ? `Focus ${pom.currentCycle}/${pom.cyclesTarget}` : pom.phase}
                </div>
                <div style={{ fontSize: 28, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                  {fmtMmSs(pom.remainingSec)}
                </div>
                <div style={{ display: "flex", justifyContent: "center", gap: 4, marginTop: 4 }}>
                  {Array.from({ length: pom.cyclesTarget }).map((_, idx) => (
                    <span
                      key={idx}
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 99,
                        background: idx < pom.currentCycle ? "var(--accent)" : "rgba(255,255,255,0.16)",
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="pill-btn active"
                  onClick={() => act({ kind: "pomodoro", action: pom.running ? "pause" : "start" })}
                >
                  {pom.running ? <Pause size={13} /> : <Play size={13} />}
                  <span>{pom.running ? "Pause" : "Start"}</span>
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => act({ kind: "pomodoro", action: "reset" })}
                >
                  <RotateCcw size={13} /> Reset
                </button>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => act({ kind: "pomodoro", action: "skip" })}
                >
                  <SkipForward size={13} /> Skip
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 11.5 }}>
                <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Focus (m)</span>
                  <input
                    type="number"
                    className="text-input"
                    style={{ width: 54 }}
                    value={pom.focusMinutes}
                    onChange={(e) =>
                      act({ kind: "pomodoro", action: "updateConfig", config: { focusMinutes: Number(e.target.value) } })
                    }
                  />
                </label>
                <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Break (m)</span>
                  <input
                    type="number"
                    className="text-input"
                    style={{ width: 54 }}
                    value={pom.breakMinutes}
                    onChange={(e) =>
                      act({ kind: "pomodoro", action: "updateConfig", config: { breakMinutes: Number(e.target.value) } })
                    }
                  />
                </label>
              </div>

              <label style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}>
                <span>Auto-start next session</span>
                <input
                  type="checkbox"
                  checked={pom.autoStartNext}
                  onChange={(e) =>
                    act({ kind: "pomodoro", action: "updateConfig", config: { autoStartNext: e.target.checked } })
                  }
                />
              </label>

              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                Break {fmtMmSs(pom.breakMinutes * 60)} next · Completed today: {pom.completedToday}
              </div>
            </div>
          </div>
        )}

        {tab === "countdown" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, height: "100%" }}>
            <div style={{ fontSize: 38, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {fmtMmSs(cd.remainingSec)}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {[5, 10, 15, 30, 45].map((m) => (
                <button
                  key={m}
                  type="button"
                  className="pill-btn"
                  onClick={() => act({ kind: "countdown", action: "setMinutes", minutes: m })}
                >
                  {m}m
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="pill-btn active"
                onClick={() => act({ kind: "countdown", action: cd.running ? "pause" : "start" })}
              >
                {cd.running ? <Pause size={13} /> : <Play size={13} />}
                <span>{cd.running ? "Pause" : "Start"}</span>
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => act({ kind: "countdown", action: "reset" })}
              >
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          </div>
        )}

        {tab === "stopwatch" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, height: "100%" }}>
            <div style={{ fontSize: 38, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {fmtMmSs(Math.floor((sw.elapsedMs || 0) / 1000))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="pill-btn active"
                onClick={() => act({ kind: "stopwatch", action: sw.running ? "pause" : "start" })}
              >
                {sw.running ? <Pause size={13} /> : <Play size={13} />}
                <span>{sw.running ? "Pause" : "Start"}</span>
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={() => act({ kind: "stopwatch", action: "reset" })}
              >
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          </div>
        )}

        {tab === "water" && (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, height: "100%" }}>
            <div style={{ fontSize: 28, fontWeight: 700 }}>
              {water.glasses} / {water.goal} glasses
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
              {Array.from({ length: water.goal }).map((_, idx) => (
                <div
                  key={idx}
                  style={{
                    width: 24,
                    height: 30,
                    borderRadius: 6,
                    border: "1px solid var(--accent-border)",
                    background: idx < water.glasses ? "var(--accent)" : "rgba(255,255,255,0.04)",
                  }}
                />
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="pill-btn"
                onClick={() => act({ kind: "water", action: "subGlass" })}
              >
                -1 Glass
              </button>
              <button
                type="button"
                className="pill-btn active"
                onClick={() => act({ kind: "water", action: "addGlass" })}
              >
                +1 Glass
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TimersModule;
