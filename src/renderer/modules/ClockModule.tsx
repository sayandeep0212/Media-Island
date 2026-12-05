import React, { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

const TIMEZONE_PRESETS = [
  { label: "New York", timeZone: "America/New_York" },
  { label: "London", timeZone: "Europe/London" },
  { label: "Paris", timeZone: "Europe/Paris" },
  { label: "Dubai", timeZone: "Asia/Dubai" },
  { label: "Mumbai", timeZone: "Asia/Kolkata" },
  { label: "Singapore", timeZone: "Asia/Singapore" },
  { label: "Tokyo", timeZone: "Asia/Tokyo" },
  { label: "Sydney", timeZone: "Australia/Sydney" },
  { label: "UTC", timeZone: "UTC" },
];

export const ClockModule: React.FC<{ settings: any }> = ({ settings }) => {
  const [now, setNow] = useState(() => new Date());
  const [selectedTz, setSelectedTz] = useState(TIMEZONE_PRESETS[0].timeZone);

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const is24 = settings?.timeFormat === "24h";
  const showSeconds = settings?.clockShowSeconds ?? true;
  const showDate = settings?.clockShowDate ?? true;
  const dateStyle = settings?.clockDateStyle || "short";
  const clockStyle = settings?.clockStyle || "digital";
  const worldClocks: Array<{ id: string; label: string; timeZone: string }> =
    settings?.worldClocks ?? [];

  const timeString = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: showSeconds ? "2-digit" : undefined,
    hour12: !is24,
  });

  const dateString =
    dateStyle === "full"
      ? now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })
      : dateStyle === "compact"
      ? now.toLocaleDateString("en-GB")
      : now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const localDay = now.toLocaleDateString("en-CA");

  // Analog hands angles
  const secDeg = now.getSeconds() * 6;
  const minDeg = now.getMinutes() * 6 + now.getSeconds() * 0.1;
  const hrDeg = (now.getHours() % 12) * 30 + now.getMinutes() * 0.5;

  const addWorldClock = () => {
    const preset = TIMEZONE_PRESETS.find((p) => p.timeZone === selectedTz);
    if (!preset) return;
    if (worldClocks.some((w) => w.timeZone === preset.timeZone)) return;
    window.island.updateSettings({
      worldClocks: [...worldClocks, { id: preset.timeZone, label: preset.label, timeZone: preset.timeZone }],
    });
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: 10, height: "100%" }}>
      <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className={`pill-btn ${clockStyle === "digital" ? "active" : ""}`}
              onClick={() => window.island.updateSettings({ clockStyle: "digital" })}
            >
              Digital
            </button>
            <button
              type="button"
              className={`pill-btn ${clockStyle === "analog" ? "active" : ""}`}
              onClick={() => window.island.updateSettings({ clockStyle: "analog" })}
            >
              Analog
            </button>
          </div>
          <span style={{ fontSize: 10.5, color: "var(--muted)" }}>{localTz}</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flex: 1 }}>
          {clockStyle === "digital" ? (
            <div style={{ fontSize: 34, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
              {timeString}
            </div>
          ) : (
            <svg width="118" height="118" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="54" stroke="rgba(255,255,255,0.16)" strokeWidth="2.5" fill="rgba(255,255,255,0.03)" />
              <line x1="60" y1="60" x2="60" y2="28" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" transform={`rotate(${hrDeg} 60 60)`} />
              <line x1="60" y1="60" x2="60" y2="18" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" transform={`rotate(${minDeg} 60 60)`} />
              {showSeconds && (
                <line x1="60" y1="64" x2="60" y2="14" stroke="#f43f5e" strokeWidth="1.5" strokeLinecap="round" transform={`rotate(${secDeg} 60 60)`} />
              )}
              <circle cx="60" cy="60" r="3" fill="#fff" />
            </svg>
          )}
          {showDate && (
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>{dateString}</div>
          )}
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", fontSize: 11 }}>
          <button
            type="button"
            className="pill-btn"
            onClick={() => window.island.updateSettings({ timeFormat: is24 ? "12h" : "24h" })}
          >
            {is24 ? "24h" : "12h"}
          </button>
          <button
            type="button"
            className={`pill-btn ${showSeconds ? "active" : ""}`}
            onClick={() => window.island.updateSettings({ clockShowSeconds: !showSeconds })}
          >
            Seconds
          </button>
          <button
            type="button"
            className="pill-btn"
            onClick={() => {
              const next = dateStyle === "short" ? "full" : dateStyle === "full" ? "compact" : "short";
              window.island.updateSettings({ clockDateStyle: next });
            }}
          >
            Date: {dateStyle}
          </button>
        </div>
      </div>

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
        <div style={{ display: "flex", gap: 5 }}>
          <select
            className="text-input"
            style={{ flex: 1, fontSize: 11 }}
            value={selectedTz}
            onChange={(e) => setSelectedTz(e.target.value)}
          >
            {TIMEZONE_PRESETS.map((p) => (
              <option key={p.timeZone} value={p.timeZone}>
                {p.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn-icon" style={{ width: 28, height: 28 }} onClick={addWorldClock}>
            <Plus size={13} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
          {worldClocks.map((w) => {
            const wTime = now.toLocaleTimeString([], {
              timeZone: w.timeZone,
              hour: "2-digit",
              minute: "2-digit",
              hour12: !is24,
            });
            const wDay = now.toLocaleDateString("en-CA", { timeZone: w.timeZone });
            const dayLabel = wDay > localDay ? "Tomorrow" : wDay < localDay ? "Yesterday" : "Today";
            return (
              <div
                key={w.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "6px 8px",
                  borderRadius: 10,
                  background: "rgba(255,255,255,0.035)",
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>{w.label}</div>
                  <div style={{ fontSize: 10, color: "var(--muted)" }}>{dayLabel}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                    {wTime}
                  </span>
                  <button
                    type="button"
                    className="btn-icon"
                    style={{ width: 24, height: 24 }}
                    onClick={() =>
                      window.island.updateSettings({
                        worldClocks: worldClocks.filter((x) => x.id !== w.id),
                      })
                    }
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ClockModule;
