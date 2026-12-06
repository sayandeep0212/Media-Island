import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Bot,
  Download,
  Keyboard,
  Monitor,
  Palette,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { MODULE_MANIFESTS } from "@shared/modules";
import type { ModuleId } from "@shared/protocol";
import { getStickersList } from "./components/StickerBadge";
import type { StickerEntry } from "./types";
import "./styles.css";

type SettingsTab = "general" | "appearance" | "media" | "ai" | "shortcuts" | "mobile" | "backup";

const SettingsApp: React.FC = () => {
  const [tab, setTab] = useState<SettingsTab>(() => {
    const p = new URLSearchParams(window.location.search).get("tab");
    return (p as SettingsTab) || "general";
  });
  const [settings, setSettings] = useState<any>(null);
  const [displays, setDisplays] = useState<any[]>([]);
  const [pairing, setPairing] = useState<any>(null);
  const [healthCheck, setHealthCheck] = useState<any>(null);
  const [stickers, setStickers] = useState<StickerEntry[]>([]);
  const [statusBanner, setStatusBanner] = useState("");
  const [priorityDraft, setPriorityDraft] = useState("");
  const [ignoredDraft, setIgnoredDraft] = useState("");

  useEffect(() => {
    window.island.getSettings().then((s) => {
      setSettings(s);
      setPriorityDraft((s?.priorityMediaApps ?? []).join(", "));
      setIgnoredDraft((s?.ignoredMediaApps ?? []).join(", "));
    });
    window.island.listDisplays().then(setDisplays);
    window.island.getPairingInfo().then(setPairing);
    window.island.runSourceHealthCheck().then(setHealthCheck);
    getStickersList().then(setStickers);

    const off = window.island.on("settings:changed", (s: any) => setSettings(s));
    return () => off();
  }, []);

  if (!settings) {
    return <div style={{ padding: 28, color: "var(--muted)" }}>Loading Settings...</div>;
  }

  const update = async (patch: Record<string, unknown>) => {
    const next = await window.island.updateSettings(patch);
    setSettings(next);
  };

  const navItems: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: "general", label: "General & Behavior", icon: <Monitor size={15} /> },
    { id: "appearance", label: "Appearance & Glow", icon: <Palette size={15} /> },
    { id: "media", label: "Media Sources", icon: <Activity size={15} /> },
    { id: "ai", label: "AI Chat & Voice Keys", icon: <Bot size={15} /> },
    { id: "shortcuts", label: "Shortcuts", icon: <Keyboard size={15} /> },
    { id: "mobile", label: "Mobile Pairing", icon: <Smartphone size={15} /> },
    { id: "backup", label: "Backup & Diagnostics", icon: <ShieldAlert size={15} /> },
  ];

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "#080a0f", color: "#f4f6fb" }}>
      <aside
        style={{
          width: 230,
          borderRight: "1px solid rgba(255,255,255,0.08)",
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <Sparkles size={18} color={settings.accentColor || "#22d3ee"} />
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>Media Island</div>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>Settings v2.0.0</div>
          </div>
        </div>
        {navItems.map((n) => (
          <button
            key={n.id}
            type="button"
            className={`pill-btn ${tab === n.id ? "active" : ""}`}
            style={{
              justifyContent: "flex-start",
              padding: "9px 12px",
              borderRadius: 10,
              fontSize: 12.5,
            }}
            onClick={() => setTab(n.id)}
          >
            {n.icon}
            <span>{n.label}</span>
          </button>
        ))}
        {statusBanner && (
          <div style={{ marginTop: "auto", fontSize: 11, color: "var(--ok)", padding: 8 }} className="card">
            {statusBanner}
          </div>
        )}
      </aside>

      <main style={{ flex: 1, padding: 26, maxWidth: 680 }}>
        {tab === "general" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>General & Notch Behavior</h2>

            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Expand trigger</span>
                <select
                  className="text-input"
                  value={settings.expandTrigger}
                  onChange={(e) => update({ expandTrigger: e.target.value })}
                >
                  <option value="hover">Hover to expand (shrink when cursor leaves)</option>
                  <option value="click">Click to expand (stay open)</option>
                </select>
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>
                  Auto-collapse delay ({settings.collapseDelayMs ?? 85} ms)
                </span>
                <input
                  type="range"
                  min={30}
                  max={1000}
                  step={15}
                  value={settings.collapseDelayMs ?? 85}
                  onChange={(e) => update({ collapseDelayMs: Number(e.target.value) })}
                  style={{ width: 170, accentColor: settings.accentColor }}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Idle notch style</span>
                <select
                  className="text-input"
                  value={settings.idleStyle}
                  onChange={(e) => update({ idleStyle: e.target.value })}
                >
                  <option value="sticker">Notch Stickers (StickItUpX — Random / Manual)</option>
                  <option value="eyes">Animated Eyes</option>
                  <option value="wave">Ambient Wave</option>
                  <option value="clock">Clock</option>
                  <option value="none">Minimal Clean</option>
                </select>
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Monitor</span>
                <select
                  className="text-input"
                  value={settings.monitorId ?? ""}
                  onChange={(e) =>
                    update({ monitorId: e.target.value ? Number(e.target.value) : null, customPosition: null })
                  }
                >
                  <option value="">Primary Display</option>
                  {displays.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.bounds.width}×{d.bounds.height} @ {d.scaleFactor * 100}%)
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Auto-hide during fullscreen games & videos</span>
                <input
                  type="checkbox"
                  checked={settings.hideOnFullscreen}
                  onChange={(e) => update({ hideOnFullscreen: e.target.checked })}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Launch Media Island on Windows startup</span>
                <input
                  type="checkbox"
                  checked={settings.launchAtStartup}
                  onChange={(e) => update({ launchAtStartup: e.target.checked })}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Reduce motion animations</span>
                <input
                  type="checkbox"
                  checked={settings.reducedMotion}
                  onChange={(e) => update({ reducedMotion: e.target.checked })}
                />
              </label>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => window.island.snapToTopCenter()}
                >
                  Snap Island Back to Top-Center
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "appearance" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Appearance, Stickers & Neon Edge Glow</h2>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Accent color</span>
                <input
                  type="color"
                  value={settings.accentColor}
                  onChange={(e) => update({ accentColor: e.target.value })}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Spinning 3D Vinyl on Media tab</span>
                <input
                  type="checkbox"
                  checked={settings.showVinyl}
                  onChange={(e) => update({ showVinyl: e.target.checked })}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Neon Edge Glow</span>
                <input
                  type="checkbox"
                  checked={settings.glow?.enabled}
                  onChange={(e) => update({ glow: { ...settings.glow, enabled: e.target.checked } })}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Glow Mode</span>
                <select
                  className="text-input"
                  value={settings.glow?.mode || "aurora"}
                  onChange={(e) => update({ glow: { ...settings.glow, mode: e.target.value } })}
                >
                  <option value="aurora">Aurora</option>
                  <option value="accent">Match Accent</option>
                  <option value="cyan">Cyan</option>
                  <option value="pink">Pink</option>
                  <option value="sunset">Sunset</option>
                  <option value="emerald">Emerald</option>
                  <option value="purple">Purple</option>
                  <option value="custom">Custom Color</option>
                </select>
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Custom Glow Color</span>
                <input
                  type="color"
                  value={settings.glow?.customColor || "#00f0ff"}
                  onChange={(e) =>
                    update({
                      glow: { ...settings.glow, mode: "custom", customColor: e.target.value },
                    })
                  }
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 13 }}>
                  Glow Opacity & Intensity ({Math.round(settings.glow?.brightness ?? 100)}%)
                </span>
                <input
                  type="range"
                  min={10}
                  max={150}
                  step={5}
                  value={Math.max(10, Math.min(150, settings.glow?.brightness ?? 100))}
                  onChange={(e) =>
                    update({
                      glow: { ...settings.glow, brightness: Number(e.target.value) },
                    })
                  }
                  style={{ width: 180, accentColor: "var(--accent)" }}
                />
              </label>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Sleep Blackout Overlay</span>
                <input
                  type="checkbox"
                  checked={settings.glow?.sleepBlackout}
                  onChange={(e) =>
                    update({ glow: { ...settings.glow, sleepBlackout: e.target.checked } })
                  }
                />
              </label>
            </div>

            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>
                  StickItUpX Notch Stickers ({stickers.length} total)
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button
                    type="button"
                    className={`pill-btn ${settings.idleStyle === "sticker" ? "active" : ""}`}
                    onClick={() => update({ idleStyle: settings.idleStyle === "sticker" ? "eyes" : "sticker" })}
                  >
                    {settings.idleStyle === "sticker" ? "Idle Mode: Stickers (ON)" : "Use Stickers on Idle Notch"}
                  </button>
                  <button
                    type="button"
                    className={`pill-btn ${settings.currentSticker === "random" || settings.currentSticker === "auto" ? "active" : ""}`}
                    onClick={() => update({ idleStyle: "sticker", currentSticker: "random" })}
                  >
                    Random (Auto 30s)
                  </button>
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                {stickers.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`pill-btn ${settings.currentSticker === s.id ? "active" : ""}`}
                    onClick={() => update({ idleStyle: "sticker", currentSticker: s.id })}
                    style={{ padding: "5px 8px" }}
                  >
                    <span
                      style={{ width: 20, height: 20, display: "inline-flex" }}
                      dangerouslySetInnerHTML={{ __html: s.svg }}
                    />
                    <span>{s.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "media" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Extension-Free Media Detection</h2>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Windows GSMTC & WASAPI Status</span>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => window.island.runSourceHealthCheck().then(setHealthCheck)}
                >
                  <RefreshCw size={12} /> Re-check
                </button>
              </div>
              {healthCheck && (
                <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
                  <div>Native Sidecar: {healthCheck.sidecarOk ? "Running" : "Stopped"}</div>
                  <div>Active GSMTC Sessions: {healthCheck.gsmtcSessionCount}</div>
                  {healthCheck.detectedApps?.length > 0 && (
                    <div>Detected Players: {healthCheck.detectedApps.join(", ")}</div>
                  )}
                  {healthCheck.notes?.map((n: string, i: number) => (
                    <div key={i} style={{ marginTop: 4, color: "#cbd5e1" }}>
                      {n}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ fontSize: 12.5 }}>
                Priority Apps (comma separated, first match wins when multiple play)
                <input
                  className="text-input"
                  style={{ width: "100%", marginTop: 5 }}
                  value={priorityDraft}
                  onChange={(e) => setPriorityDraft(e.target.value)}
                />
              </label>
              <label style={{ fontSize: 12.5 }}>
                Ignored Apps (comma separated, hidden from Media Island)
                <input
                  className="text-input"
                  style={{ width: "100%", marginTop: 5 }}
                  value={ignoredDraft}
                  onChange={(e) => setIgnoredDraft(e.target.value)}
                />
              </label>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 12.5 }}>
                  Optional Chrome Extension Enhanced Mode (off by default; GSMTC handles all browsers)
                </span>
                <input
                  type="checkbox"
                  checked={settings.enhancedExtensionMode}
                  onChange={(e) => update({ enhancedExtensionMode: e.target.checked })}
                />
              </label>
              <div>
                <button
                  type="button"
                  className="pill-btn active"
                  onClick={() => {
                    update({
                      priorityMediaApps: priorityDraft
                        .split(",")
                        .map((x) => x.trim().toLowerCase())
                        .filter(Boolean),
                      ignoredMediaApps: ignoredDraft
                        .split(",")
                        .map((x) => x.trim().toLowerCase())
                        .filter(Boolean),
                    });
                    setStatusBanner("Media priority & ignore lists saved.");
                  }}
                >
                  Save Media Preferences
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "ai" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>AI Chat & Voice Assistant Keys</h2>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
                Configure both keys for automatic quota failover: when one provider reaches its rate limit or quota, Media Island automatically switches to the other provider for both Desktop and Mobile commands. Keys stay local on your PC and are never exported or sent to the phone browser.
              </div>

              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Primary AI Provider</span>
                <select
                  className="text-input"
                  value={settings.aiPrimaryProvider || "groq"}
                  onChange={(e) => update({ aiPrimaryProvider: e.target.value })}
                >
                  <option value="groq">Groq first (failover to Gemini)</option>
                  <option value="gemini">Gemini first (failover to Groq)</option>
                </select>
              </label>

              <label style={{ fontSize: 12.5 }}>
                Groq API Key (gsk_...)
                <input
                  type="password"
                  className="text-input"
                  style={{ width: "100%", marginTop: 5 }}
                  placeholder="gsk_..."
                  value={settings.groqApiKey || ""}
                  onChange={(e) => update({ groqApiKey: e.target.value })}
                />
              </label>

              <label style={{ fontSize: 12.5 }}>
                Gemini API Key (AIza...)
                <input
                  type="password"
                  className="text-input"
                  style={{ width: "100%", marginTop: 5 }}
                  placeholder="AIza..."
                  value={settings.geminiApiKey || ""}
                  onChange={(e) => update({ geminiApiKey: e.target.value })}
                />
              </label>
            </div>
          </div>
        )}

        {tab === "shortcuts" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Keyboard Shortcuts</h2>
            <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13 }}>Toggle Expand / Show Island</span>
                <input
                  className="text-input"
                  value={settings.shortcuts?.toggleIsland || ""}
                  onChange={(e) =>
                    update({
                      shortcuts: { ...settings.shortcuts, toggleIsland: e.target.value },
                    })
                  }
                />
              </label>
              {MODULE_MANIFESTS.slice(0, 9).map((m) => (
                <label
                  key={m.id}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
                >
                  <span style={{ fontSize: 12.5 }}>{m.name}</span>
                  <input
                    className="text-input"
                    value={settings.shortcuts?.modules?.[m.id as ModuleId] || ""}
                    onChange={(e) =>
                      update({
                        shortcuts: {
                          ...settings.shortcuts,
                          modules: {
                            ...settings.shortcuts.modules,
                            [m.id]: e.target.value,
                          },
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {tab === "mobile" && pairing && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Mobile PWA Remote Pairing</h2>
            <div className="card" style={{ display: "flex", gap: 18, alignItems: "center" }}>
              <img
                src={pairing.qrDataUrl}
                alt="Pairing QR"
                style={{ width: 170, height: 170, borderRadius: 12, border: "1px solid rgba(255,255,255,0.1)" }}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
                <div>
                  <strong>Room ID:</strong> <code>{pairing.roomCode}</code>
                </div>
                {pairing.pairingKey && (
                  <div>
                    <strong>E2EE Pairing Key:</strong>{" "}
                    <code>{pairing.pairingKey.slice(0, 8)}••••••••</code>{" "}
                    <button
                      type="button"
                      className="pill-btn"
                      style={{ marginLeft: 6, padding: "2px 8px", fontSize: 11 }}
                      onClick={() => {
                        navigator.clipboard?.writeText(pairing.pairingKey);
                        setStatusBanner("Copied E2EE Pairing Key to clipboard.");
                      }}
                    >
                      Copy Key
                    </button>
                  </div>
                )}
                <div>
                  <strong>LAN Direct:</strong> <code>{pairing.lanUrl}</code>
                </div>
                <div>
                  <strong>Cloud PWA:</strong>{" "}
                  <a
                    href={pairing.webUrl}
                    onClick={(e) => {
                      e.preventDefault();
                      window.island.openExternal(pairing.qrPayloadUrl);
                    }}
                    style={{ color: "var(--accent)" }}
                  >
                    Open Web Remote
                  </a>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={async () => {
                      await window.island.rotateRoomCode();
                      window.island.getPairingInfo().then(setPairing);
                      setStatusBanner("Room rotated & previous pairings invalidated.");
                    }}
                  >
                    <RefreshCw size={12} /> Rotate Room ID
                  </button>
                </div>
              </div>
            </div>

            <div className="card">
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                Paired Devices ({(pairing.pairedDevices || []).length})
              </div>
              {(pairing.pairedDevices || []).length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--muted)" }}>
                  Scan the QR code with media-island.web.app or the LAN URL on your phone.
                </div>
              ) : (
                pairing.pairedDevices.map((d: any) => (
                  <div
                    key={d.deviceId}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "6px 0",
                      borderBottom: "1px solid rgba(255,255,255,0.06)",
                      fontSize: 12,
                    }}
                  >
                    <span>
                      {d.label} ({d.deviceId.slice(0, 8)}…) {d.revoked ? "· REVOKED" : ""}
                    </span>
                    {!d.revoked && (
                      <button
                        type="button"
                        className="pill-btn"
                        onClick={async () => {
                          await window.island.revokeDevice(d.deviceId);
                          window.island.getPairingInfo().then(setPairing);
                        }}
                      >
                        <Trash2 size={12} /> Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === "backup" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 18 }}>Backup & Diagnostics</h2>
            <div className="card" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="pill-btn"
                onClick={async () => {
                  const res = await window.island.exportSettings();
                  if (res.saved) setStatusBanner(`Exported settings to ${res.path}`);
                }}
              >
                <Download size={13} /> Export Settings JSON
              </button>
              <button
                type="button"
                className="pill-btn"
                onClick={async () => {
                  const res = await window.island.importSettings();
                  if (res.imported) setStatusBanner("Imported settings successfully.");
                }}
              >
                <Upload size={13} /> Import Settings JSON
              </button>
              <button
                type="button"
                className="pill-btn active"
                onClick={async () => {
                  const res = await window.island.exportDiagnostics();
                  if (res.saved) setStatusBanner(`Saved diagnostics bundle to ${res.path}`);
                }}
              >
                <ShieldAlert size={13} /> Export Diagnostics Bundle
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

createRoot(document.getElementById("root")!).render(<SettingsApp />);
