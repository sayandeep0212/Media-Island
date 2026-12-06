import React, { useEffect, useState } from "react";
import { Calculator, FileText, Folder, Lock, Moon, Settings, Shuffle, Sparkles, Terminal } from "lucide-react";
import { getStickersList } from "../components/StickerBadge";

function renderAppGlyph(app: { id?: string; name?: string; icon?: string; target?: string; bg?: string }, nativeDataUrl?: string) {
  if (nativeDataUrl) {
    return (
      <img
        src={nativeDataUrl}
        alt={app.name || ""}
        style={{
          width: 34,
          height: 34,
          borderRadius: 9,
          objectFit: "contain",
          filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.45))",
        }}
      />
    );
  }

  const key = `${app.id || ""} ${app.name || ""} ${app.icon || ""} ${app.target || ""}`.toLowerCase();

  if (key.includes("spotify")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: "#1DB954",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M5 9.2c4.8-1.4 10.2-1 14.3 1.2" stroke="#08120c" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M6.4 13c3.9-1.1 8.3-.7 11.6 1" stroke="#08120c" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M7.8 16.5c2.9-.8 6.2-.5 8.8.8" stroke="#08120c" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  if (key.includes("chrome")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: "rgba(255,255,255,0.08)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="10" fill="#EA4335" />
          <path d="M12 7h9.2A10 10 0 0 1 12 22V12z" fill="#FBBC05" />
          <path d="M3.5 7.2L8.2 15.2A10 10 0 0 0 12 22l4.4-7.6L12 7z" fill="#34A853" />
          <circle cx="12" cy="12" r="4.5" fill="#fff" />
          <circle cx="12" cy="12" r="3.4" fill="#4285F4" />
        </svg>
      </span>
    );
  }

  if (key.includes("vscode") || key.includes("vs code") || key.includes("code.exe")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: "#007ACC",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path d="M16.5 3.5L21 5.6v12.8l-4.5 2.1L7 12l9.5-8.5z" fill="#ffffff" opacity="0.95" />
          <path d="M4.2 8.2L7 12l-2.8 3.8L3 14.9V9.1l1.2-.9z" fill="#bae6fd" />
        </svg>
      </span>
    );
  }

  if (key.includes("whatsapp")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: "#25D366",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3.5a8.4 8.4 0 0 0-7.2 12.7L3.8 20l3.9-1A8.5 8.5 0 1 0 12 3.5z"
            stroke="#fff"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M9.3 8.8c.3-.4.6-.4.9 0l.8 1.2c.2.3.1.6-.1.9l-.5.6c.5 1 1.4 1.9 2.4 2.4l.6-.5c.3-.2.6-.3.9-.1l1.2.8c.4.3.4.6 0 .9-.7.7-1.7 1-2.8.6-2-.7-3.9-2.6-4.6-4.6-.4-1.1-.1-2.1.6-2.8z"
            fill="#fff"
          />
        </svg>
      </span>
    );
  }

  if (key.includes("telegram")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: "#26A5E4",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
          <path
            d="M20.5 4.8L3.7 11.4c-.8.3-.8 1.4 0 1.7l4.2 1.4 1.6 4.7c.2.7 1.1.8 1.6.3l2.4-2.3 4.3 3.2c.6.4 1.4.1 1.6-.6l2.4-13.7c.2-.9-.6-1.6-1.3-1.3z"
            fill="#fff"
          />
        </svg>
      </span>
    );
  }

  if (key.includes("settings")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: app.bg || "#6366f1",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
        }}
      >
        <Settings size={17} />
      </span>
    );
  }

  if (key.includes("calc")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: app.bg || "#f59e0b",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
        }}
      >
        <Calculator size={17} />
      </span>
    );
  }

  if (key.includes("terminal") || key.includes("wt.exe")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: app.bg || "#27272a",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
        }}
      >
        <Terminal size={17} />
      </span>
    );
  }

  if (key.includes("folder") || key.includes("explorer") || key.includes("files")) {
    return (
      <span
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          background: app.bg || "#eab308",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
        }}
      >
        <Folder size={17} />
      </span>
    );
  }

  return (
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
      <FileText size={17} />
    </span>
  );
}

export const QuickActionsModule: React.FC<{ settings: any }> = ({ settings }) => {
  const pinned = settings?.pinnedApps ?? [];
  const glow = settings?.glow ?? {};
  const [nativeIcons, setNativeIcons] = useState<Record<string, string>>({});
  const [stickers, setStickers] = useState<Array<{ id: string; name: string; svg: string }>>([]);

  useEffect(() => {
    getStickersList().then(setStickers).catch(() => {});
  }, []);

  useEffect(() => {
    window.island
      .resolveAppIcons()
      .then((map) => setNativeIcons(map || {}))
      .catch(() => {});
  }, [settings?.pinnedApps]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="card" style={{ padding: "10px 12px" }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: "#f4f6fb" }}>
          Pinned Apps
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 8 }}>
          {pinned.map((app: any) => (
            <button
              key={app.id}
              type="button"
              className="card card-interactive"
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                padding: "9px 6px",
                color: "#f4f6fb",
              }}
              onClick={() => window.island.launchPinnedApp(app.id)}
              title={`Launch ${app.name}`}
            >
              {renderAppGlyph(app, nativeIcons[app.id])}
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 500,
                  color: "#f4f6fb",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: "100%",
                }}
              >
                {app.name}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="card" style={{ padding: "10px 12px", display: "flex", flexDirection: "column", gap: 9 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "#f4f6fb" }}>
            System, Glow Color & Opacity
          </span>
          <span style={{ fontSize: 11, color: "var(--muted)" }}>
            Opacity {Math.round(glow.brightness ?? 100)}%
          </span>
        </div>

        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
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
            <Moon size={13} /> {glow.sleepBlackout ? "Sleep Blackout: ON" : "Blackout"}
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

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {(
            [
              { id: "aurora", label: "Aurora", color: "#00f0ff" },
              { id: "accent", label: "Accent", color: settings?.accentColor || "#22d3ee" },
              { id: "cyan", label: "Cyan", color: "#00f0ff" },
              { id: "pink", label: "Pink", color: "#ff2a6d" },
              { id: "sunset", label: "Sunset", color: "#ff8a3d" },
              { id: "emerald", label: "Emerald", color: "#05ffa1" },
              { id: "purple", label: "Purple", color: "#b537f2" },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`pill-btn ${(glow.mode || "aurora") === m.id ? "active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 10.5 }}
              onClick={() => window.island.setGlowConfig({ enabled: true, mode: m.id })}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  background:
                    m.id === "aurora"
                      ? "linear-gradient(135deg, #00f0ff, #b537f2, #ff8a3d)"
                      : m.color,
                  display: "inline-block",
                }}
              />
              {m.label}
            </button>
          ))}
          <label
            title="Custom glow color"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontSize: 10.5,
              color: "var(--muted)",
              cursor: "pointer",
            }}
          >
            <span>Custom</span>
            <input
              type="color"
              value={glow.customColor || "#00f0ff"}
              onChange={(e) =>
                window.island.setGlowConfig({
                  enabled: true,
                  mode: "custom",
                  customColor: e.target.value,
                })
              }
              style={{ width: 22, height: 22, border: "none", background: "transparent", padding: 0, cursor: "pointer" }}
            />
          </label>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }}>
            Glow Opacity
          </span>
          <input
            type="range"
            min={10}
            max={150}
            step={5}
            value={Math.max(10, Math.min(150, glow.brightness ?? 100))}
            onChange={(e) =>
              window.island.setGlowConfig({ brightness: Number(e.target.value) })
            }
            style={{ flex: 1, accentColor: "var(--accent)" }}
          />
          <span style={{ fontSize: 11, fontWeight: 600, minWidth: 36, textAlign: "right" }}>
            {Math.round(glow.brightness ?? 100)}%
          </span>
        </div>
      </div>

      {/* Idle Notch Style & StickItUpX Stickers */}
      <div className="card" style={{ padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "#f4f6fb" }}>
            Idle Notch Style & StickItUpX Stickers
          </span>
          <div style={{ display: "flex", gap: 5 }}>
            <button
              type="button"
              className={`pill-btn ${settings?.currentSticker === "random" || settings?.currentSticker === "auto" ? "active" : ""}`}
              style={{ padding: "3px 8px", fontSize: 10.5 }}
              onClick={() => window.island.updateSettings({ idleStyle: "sticker", currentSticker: "random" })}
            >
              <Shuffle size={11} /> Auto 30s
            </button>
            <button
              type="button"
              className="pill-btn"
              style={{ padding: "3px 8px", fontSize: 10.5 }}
              onClick={() => {
                if (!stickers.length) return;
                const pick = stickers[Math.floor(Math.random() * stickers.length)];
                if (pick) window.island.updateSettings({ idleStyle: "sticker", currentSticker: pick.id });
              }}
            >
              Pick Random
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {[
            { id: "sticker", label: "Notch Stickers" },
            { id: "eyes", label: "Animated Eyes" },
            { id: "wave", label: "Wave" },
            { id: "clock", label: "Clock" },
            { id: "none", label: "Minimal" },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              className={`pill-btn ${(settings?.idleStyle || "eyes") === m.id ? "active" : ""}`}
              style={{ padding: "3px 9px", fontSize: 10.5 }}
              onClick={() => window.island.updateSettings({ idleStyle: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>

        {stickers.length > 0 && (
          <div style={{ display: "flex", gap: 5, flexWrap: "wrap", maxHeight: 82, overflowY: "auto" }}>
            {stickers.map((s) => (
              <button
                key={s.id}
                type="button"
                title={s.name}
                className={`pill-btn ${settings?.currentSticker === s.id ? "active" : ""}`}
                style={{ padding: "4px 6px" }}
                onClick={() => window.island.updateSettings({ idleStyle: "sticker", currentSticker: s.id })}
              >
                <span
                  style={{ width: 17, height: 17, display: "inline-flex" }}
                  dangerouslySetInnerHTML={{ __html: s.svg }}
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default QuickActionsModule;
