import React, { useEffect, useState } from "react";
import { Play, Pause, Plus, Music2, Clipboard, Activity, Bluetooth } from "lucide-react";
import { WeatherVisual } from "../components/WeatherVisual";
import type { BluetoothDevice, MediaSnapshot, ModuleId, SystemStatus } from "../types";

const RingGauge: React.FC<{ value: number; label: string; color: string }> = ({
  value,
  label,
  color,
}) => {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const r = 15;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
      <svg width="38" height="38" viewBox="0 0 38 38">
        <circle cx="19" cy="19" r={r} stroke="rgba(255,255,255,0.08)" strokeWidth="3.5" fill="none" />
        <circle
          cx="19"
          cy="19"
          r={r}
          stroke={color}
          strokeWidth="3.5"
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 19 19)"
        />
        <text x="19" y="22" textAnchor="middle" fill="#fff" fontSize="9.5" fontWeight="600">
          {pct}%
        </text>
      </svg>
      <span style={{ fontSize: 10, color: "var(--muted)" }}>{label}</span>
    </div>
  );
};

function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = String(Math.floor(sec % 60)).padStart(2, "0");
  return `${m}:${s}`;
}

export const HomeModule: React.FC<{
  mediaSnap: MediaSnapshot;
  systemStatus: SystemStatus | null;
  timersSnap: any;
  settings?: any;
  onNavigate: (id: ModuleId) => void;
}> = ({ mediaSnap, systemStatus, timersSnap, settings, onNavigate }) => {
  const [weather, setWeather] = useState<any>(null);
  const [clipState, setClipState] = useState<any>(null);
  const [screenSum, setScreenSum] = useState<any>(null);
  const [btDevices, setBtDevices] = useState<BluetoothDevice[]>([]);
  const [quickNote, setQuickNote] = useState("");
  const unit: "c" | "f" = settings?.weatherUnit || "c";
  const fmtTemp = (c: number) => `${Math.round(unit === "f" ? (c * 9) / 5 + 32 : c)}°`;

  useEffect(() => {
    window.island.weatherGet(false).then(setWeather).catch(() => {});
  }, [settings?.weatherLocation?.name, settings?.weatherLocation?.latitude]);

  useEffect(() => {
    window.island.clipboardGet().then(setClipState).catch(() => {});
    window.island.screentimeGet().then(setScreenSum).catch(() => {});
    window.island.listBluetoothDevices(false).then(setBtDevices).catch(() => {});
  }, []);

  const addQuickNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = quickNote.trim();
    if (!text) return;
    await window.island.notesCreate(text.slice(0, 42), text);
    setQuickNote("");
    onNavigate("notes");
  };

  const todayStr = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  const latestClip = clipState?.items?.[0];
  const pom = timersSnap?.pomodoro;
  const totalMin = Math.round((screenSum?.todayTotalSec || 0) / 60);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{todayStr}</div>
        {mediaSnap.active && (
          <div
            onClick={() => onNavigate("media")}
            className="pill-btn active"
            style={{ maxWidth: 320, overflow: "hidden" }}
          >
            <Music2 size={12} />
            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {mediaSnap.active.title}
            </span>
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                window.island.mediaControl("playpause", mediaSnap.active?.sessionId);
              }}
              style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", display: "flex" }}
            >
              {mediaSnap.active.playing ? <Pause size={12} /> : <Play size={12} />}
            </button>
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 9 }}>
        {/* SCREEN TIME CARD */}
        <div className="card card-interactive" onClick={() => onNavigate("screentime")}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
            <span>Screen Time</span>
            <Activity size={13} color="var(--accent)" />
          </div>
          <div style={{ fontSize: 19, fontWeight: 700, marginTop: 4 }}>
            {Math.floor(totalMin / 60)}h {totalMin % 60}m
          </div>
          <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
            Top: {screenSum?.topApps?.[0]?.app || "Measuring..."}
          </div>
        </div>

        {/* SYSTEM GAUGES CARD */}
        <div className="card card-interactive" onClick={() => onNavigate("system")}>
          <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>System</div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <RingGauge value={systemStatus?.cpuPct ?? 0} label="CPU" color="#22d3ee" />
            <RingGauge value={systemStatus?.ramPct ?? 0} label="RAM" color="#a855f7" />
            <RingGauge value={systemStatus?.diskPct ?? 0} label="Disk" color="#10b981" />
          </div>
        </div>

        {/* WEATHER CARD */}
        <div className="card card-interactive" onClick={() => onNavigate("weather")}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, color: "var(--muted)" }}>
            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {weather?.locationName || "Weather"}
            </span>
            <WeatherVisual
              code={weather?.weatherCode}
              windKph={weather?.windKph}
              isDay={weather?.isDay ?? true}
              size={28}
            />
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 2 }}>
            {weather ? fmtTemp(weather.currentTempC) : "--"}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--muted)", marginTop: 2, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span>
              {weather
                ? `${weather.conditionLabel} · H:${fmtTemp(weather.highC)} L:${fmtTemp(weather.lowC)}`
                : "Tap to configure"}
            </span>
            {btDevices.find((d) => d.connected) && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 3, color: "#7dd3fc" }}>
                <Bluetooth size={10} />
                {btDevices.find((d) => d.connected)!.batteryPct >= 0
                  ? `${btDevices.find((d) => d.connected)!.batteryPct}%`
                  : "BT"}
              </span>
            )}
          </div>
        </div>

        {/* FOCUS TIMER CARD */}
        <div className="card card-interactive" onClick={() => onNavigate("timers")}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>
              Focus ({pom?.currentCycle || 1}/{pom?.cyclesTarget || 4})
            </span>
            <button
              type="button"
              className="btn-icon"
              style={{ width: 24, height: 24 }}
              onClick={(ev) => {
                ev.stopPropagation();
                window.island.timersAction({
                  kind: "pomodoro",
                  action: pom?.running ? "pause" : "start",
                });
              }}
            >
              {pom?.running ? <Pause size={12} /> : <Play size={12} />}
            </button>
          </div>
          <div style={{ fontSize: 21, fontWeight: 700, marginTop: 4 }}>
            {fmtDur(pom?.remainingSec ?? 25 * 60)}
          </div>
          <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
            {pom?.running ? "In session" : "Ready"}
          </div>
        </div>

        {/* CLIPBOARD CARD */}
        <div className="card card-interactive" onClick={() => onNavigate("clipboard")}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
            <span>Clipboard</span>
            <Clipboard size={13} />
          </div>
          <div
            style={{
              fontSize: 11.5,
              marginTop: 6,
              color: latestClip ? "var(--text)" : "var(--muted)",
              overflow: "hidden",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
            }}
          >
            {latestClip?.preview || "Nothing copied yet"}
          </div>
        </div>

        {/* QUICK NOTE CARD */}
        <form
          onSubmit={addQuickNote}
          className="card"
          style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 6 }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
            <span>Quick Note</span>
            <button
              type="button"
              style={{ background: "none", border: "none", color: "var(--accent)", fontSize: 10.5, cursor: "pointer" }}
              onClick={() => onNavigate("notes")}
            >
              Open
            </button>
          </div>
          <div style={{ display: "flex", gap: 5 }}>
            <input
              className="text-input"
              style={{ flex: 1, minWidth: 0, padding: "4px 8px", fontSize: 11 }}
              placeholder="Capture thought..."
              value={quickNote}
              onChange={(e) => setQuickNote(e.target.value)}
            />
            <button type="submit" className="btn-icon" style={{ width: 26, height: 26 }}>
              <Plus size={13} />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default HomeModule;
