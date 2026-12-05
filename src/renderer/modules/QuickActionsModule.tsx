import React from "react";
import { Calculator, FileText, Folder, Lock, Moon, Sparkles, Terminal } from "lucide-react";

function appIcon(name: string) {
  switch (name) {
    case "calculator":
      return <Calculator size={16} />;
    case "terminal":
      return <Terminal size={16} />;
    case "folder":
      return <Folder size={16} />;
    default:
      return <FileText size={16} />;
  }
}

export const QuickActionsModule: React.FC<{ settings: any }> = ({ settings }) => {
  const pinned = settings?.pinnedApps ?? [];
  const glow = settings?.glow ?? {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card">
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Pinned Apps</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
          {pinned.map((app: any) => (
            <button
              key={app.id}
              type="button"
              className="card card-interactive"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 6,
                padding: 10,
              }}
              onClick={() => window.island.launchPinnedApp(app.id)}
            >
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: app.bg || "var(--accent-soft)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                }}
              >
                {appIcon(app.icon)}
              </span>
              <span style={{ fontSize: 11.5, fontWeight: 500 }}>{app.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>System & Ambience Controls</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`pill-btn ${glow.enabled ? "active" : ""}`}
            onClick={() => window.island.setGlowConfig({ enabled: !glow.enabled })}
          >
            <Sparkles size={13} /> {glow.enabled ? "Edge Glow: ON" : "Edge Glow: OFF"}
          </button>

          <button
            type="button"
            className={`pill-btn ${glow.sleepBlackout ? "active" : ""}`}
            onClick={() => window.island.setGlowConfig({ sleepBlackout: !glow.sleepBlackout })}
          >
            <Moon size={13} /> {glow.sleepBlackout ? "Sleep Blackout: ON" : "Blackout Screen"}
          </button>

          <button
            type="button"
            className="pill-btn"
            onClick={() => window.island.systemPower("lock")}
          >
            <Lock size={13} /> Lock PC
          </button>

          <button
            type="button"
            className="pill-btn"
            onClick={() => window.island.systemPower("sleep")}
          >
            <Moon size={13} /> Sleep PC
          </button>
        </div>
      </div>
    </div>
  );
};

export default QuickActionsModule;
