import React, { useEffect, useState } from "react";
import {
  Disc3,
  Music2,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { interpolatePlaybackPosition } from "@shared/media-ranking";
import { StickerBadge } from "../components/StickerBadge";
import type { MediaSnapshot } from "../types";

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, "0");
  return `${m}:${rem}`;
}

export const MediaModule: React.FC<{
  snapshot: MediaSnapshot;
  fftBands: number[];
  settings: any;
}> = ({ snapshot, fftBands, settings }) => {
  const active = snapshot.active;
  const [posSec, setPosSec] = useState(0);
  const [scrubbing, setScrubbing] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => {
      if (!active || scrubbing !== null) return;
      setPosSec(interpolatePlaybackPosition(active));
    };
    sync();
    const timer = window.setInterval(sync, 250);
    return () => window.clearInterval(timer);
  }, [active, scrubbing]);

  if (!active) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          color: "var(--muted)",
          textAlign: "center",
        }}
      >
        <StickerBadge stickerId={settings?.currentSticker || "cat_vibe"} size={48} />
        <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text)" }}>
          No active media playing
        </div>
        <div style={{ fontSize: 11.5, maxWidth: 360 }}>
          Play audio or video in Spotify, Chrome, Edge, Firefox, VLC, or any Windows app — Media Island picks it up automatically with no extension required.
        </div>
      </div>
    );
  }

  const displayedPos = scrubbing ?? posSec;
  const duration = Math.max(0, active.durationSec);
  const remaining = active.isLive ? 0 : Math.max(0, duration - displayedPos);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%" }}>
      {/* MULTI-SOURCE CHIPS */}
      {snapshot.sessions.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`pill-btn ${snapshot.pinnedSessionId === null ? "active" : ""}`}
            onClick={() => window.island.selectMediaSource(null)}
          >
            Auto
          </button>
          {snapshot.sessions.map((s) => (
            <button
              key={s.sessionId}
              type="button"
              className={`pill-btn ${
                snapshot.pinnedSessionId === s.sessionId ||
                (!snapshot.pinnedSessionId && s.sessionId === active.sessionId)
                  ? "active"
                  : ""
              }`}
              onClick={() => window.island.selectMediaSource(s.sessionId)}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 99,
                  background: s.playing ? "#10b981" : "#64748b",
                }}
              />
              <span>{s.appName}</span>
            </button>
          ))}
        </div>
      )}

      {/* MAIN TRACK & ARTWORK CARD */}
      <div className="card" style={{ display: "flex", gap: 16, alignItems: "center", padding: 14 }}>
        <div style={{ position: "relative", width: 88, height: 88, flexShrink: 0 }}>
          {active.artDataUrl ? (
            <img
              src={active.artDataUrl}
              alt={active.title}
              className={settings?.showVinyl ? `vinyl-spin ${active.playing ? "" : "paused"}` : ""}
              style={{
                width: 88,
                height: 88,
                borderRadius: settings?.showVinyl ? 999 : 14,
                objectFit: "cover",
                border: "2px solid rgba(255,255,255,0.14)",
              }}
            />
          ) : (
            <div
              style={{
                width: 88,
                height: 88,
                borderRadius: 16,
                background: `linear-gradient(135deg, ${settings?.accentColor || "#22d3ee"}55, #1e1b4b)`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Music2 size={28} />
            </div>
          )}
          {settings?.showVinyl && (
            <Disc3
              size={18}
              style={{
                position: "absolute",
                bottom: -3,
                right: -3,
                background: "#090b10",
                borderRadius: 99,
                padding: 2,
                color: "var(--accent)",
              }}
            />
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div
              style={{
                fontSize: 15.5,
                fontWeight: 700,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {active.title}
            </div>
            {active.isAd && (
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: 6,
                  background: "rgba(245, 158, 11, 0.2)",
                  color: "#fbbf24",
                }}
              >
                AD
              </span>
            )}
          </div>

          <div
            style={{
              fontSize: 12.5,
              color: "var(--muted)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {active.artist}
            {active.album ? ` · ${active.album}` : ""}
          </div>

          {/* SEEK BAR */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
            <span style={{ fontSize: 10.5, color: "var(--muted)", width: 34 }}>
              {active.isLive ? "LIVE" : fmtTime(displayedPos)}
            </span>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.5}
              disabled={active.isLive || duration <= 0 || !active.controls.seek}
              value={duration > 0 ? Math.min(duration, displayedPos) : 0}
              onChange={(e) => setScrubbing(Number(e.target.value))}
              onMouseUp={() => {
                if (scrubbing !== null) {
                  window.island.mediaControl("seek", active.sessionId, scrubbing);
                  setPosSec(scrubbing);
                  setScrubbing(null);
                }
              }}
              style={{ flex: 1, accentColor: settings?.accentColor || "#22d3ee", cursor: "pointer" }}
            />
            <span style={{ fontSize: 10.5, color: "var(--muted)", width: 40, textAlign: "right" }}>
              {active.isLive ? "--:--" : `-${fmtTime(remaining)}`}
            </span>
          </div>

          {/* TRANSPORT CONTROLS */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {active.controls.shuffle && (
                <button
                  type="button"
                  className="btn-icon"
                  style={{
                    width: 28,
                    height: 28,
                    color: active.shuffleActive ? "var(--accent)" : "var(--muted)",
                  }}
                  onClick={() =>
                    window.island.mediaControl("shuffle", active.sessionId, !active.shuffleActive)
                  }
                >
                  <Shuffle size={13} />
                </button>
              )}

              <button
                type="button"
                className="btn-icon"
                style={{ width: 32, height: 32 }}
                disabled={!active.controls.prev}
                onClick={() => window.island.mediaControl("prev", active.sessionId)}
              >
                <SkipBack size={15} />
              </button>

              <button
                type="button"
                onClick={() => window.island.mediaControl("playpause", active.sessionId)}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 99,
                  border: "none",
                  background: "var(--accent)",
                  color: "#05070b",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                {active.playing ? <Pause size={17} /> : <Play size={17} />}
              </button>

              <button
                type="button"
                className="btn-icon"
                style={{ width: 32, height: 32 }}
                disabled={!active.controls.next}
                onClick={() => window.island.mediaControl("next", active.sessionId)}
              >
                <SkipForward size={15} />
              </button>

              {active.controls.repeat && (
                <button
                  type="button"
                  className="btn-icon"
                  style={{
                    width: 28,
                    height: 28,
                    color: active.repeatMode !== "none" ? "var(--accent)" : "var(--muted)",
                  }}
                  onClick={() => {
                    const next =
                      active.repeatMode === "none"
                        ? "list"
                        : active.repeatMode === "list"
                        ? "track"
                        : "none";
                    window.island.mediaControl("repeat", active.sessionId, next);
                  }}
                >
                  <Repeat size={13} />
                </button>
              )}
            </div>

            <StickerBadge
              stickerId={settings?.currentSticker || "cat_vibe"}
              size={28}
              spinning={active.playing}
            />
          </div>
        </div>
      </div>

      {/* LIVE 48-BAND WASAPI AUDIO SPECTRUM */}
      <div
        className="card"
        style={{
          flex: 1,
          display: "flex",
          alignItems: "flex-end",
          gap: 3,
          padding: "10px 12px",
          minHeight: 62,
        }}
      >
        {fftBands.map((amp, i) => {
          const pct = active.playing ? Math.max(8, Math.min(100, Math.round(amp * 100))) : 6;
          return (
            <div
              key={i}
              style={{
                flex: 1,
                height: `${pct}%`,
                background: active.playing ? "var(--accent)" : "rgba(255,255,255,0.14)",
                borderRadius: 99,
                opacity: active.playing ? 0.55 + amp * 0.45 : 0.4,
                transition: "height 70ms linear",
              }}
            />
          );
        })}
      </div>
    </div>
  );
};

export default MediaModule;
