import React, { useEffect, useRef, useState } from "react";
import {
  Disc3,
  Eye,
  EyeOff,
  Music2,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Video,
} from "lucide-react";
import { interpolatePlaybackPosition } from "@shared/media-ranking";
import { AudioSpectrum } from "../components/AudioSpectrum";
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
  settings: any;
}> = ({ snapshot, settings }) => {
  const active = snapshot.active;
  const [posSec, setPosSec] = useState(0);
  const [scrubbing, setScrubbing] = useState<number | null>(null);
  const [showLiveVideo, setShowLiveVideo] = useState(false);
  const [videoSources, setVideoSources] = useState<Array<{ id: string; name: string }>>([]);
  const [pickedSourceId, setPickedSourceId] = useState("");
  const [videoErr, setVideoErr] = useState("");
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);

  const likelyVideo = Boolean(
    active &&
      (active.playbackType === "video" ||
        /(youtube|vimeo|twitch|netflix|prime|hotstar|vlc|mpc|mpv|potplayer|chrome|edge|firefox|brave)/i.test(
          `${active.appName} ${active.title} ${active.artist}`
        ))
  );

  useEffect(() => {
    if (!showLiveVideo) {
      if (videoStreamRef.current) {
        videoStreamRef.current.getTracks().forEach((t) => t.stop());
        videoStreamRef.current = null;
      }
      if (videoElRef.current) {
        videoElRef.current.srcObject = null;
      }
      setVideoErr("");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const list = await window.island.captureGetSources();
        if (cancelled) return;
        const winList = list.filter((s) => s.id.startsWith("window:") || s.id.startsWith("screen:"));
        setVideoSources(winList);

        let chosenId = pickedSourceId;
        if (!chosenId || !winList.some((w) => w.id === chosenId)) {
          const titleKey = (active?.title || "").toLowerCase().slice(0, 14);
          const appKey = (active?.appName || "").toLowerCase();
          const matched =
            winList.find((w) => titleKey && w.name.toLowerCase().includes(titleKey)) ||
            winList.find((w) => appKey && w.name.toLowerCase().includes(appKey)) ||
            winList.find((w) => /(youtube|vlc|chrome|edge|firefox|mpv|mpc)/i.test(w.name)) ||
            winList.find((w) => w.id.startsWith("screen:")) ||
            winList[0];
          chosenId = matched?.id || "";
          if (chosenId) setPickedSourceId(chosenId);
        }
        if (!chosenId) {
          setVideoErr("No window found to preview.");
          return;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: "desktop",
              chromeMediaSourceId: chosenId,
              maxWidth: 640,
              maxHeight: 360,
              maxFrameRate: 30,
            },
          } as any,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoStreamRef.current) {
          videoStreamRef.current.getTracks().forEach((t) => t.stop());
        }
        videoStreamRef.current = stream;
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          await videoElRef.current.play().catch(() => {});
        }
        setVideoErr("");
      } catch (err: any) {
        if (!cancelled) setVideoErr(err?.message || "Could not preview video window");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showLiveVideo, pickedSourceId, active?.sessionId]);

  useEffect(() => {
    return () => {
      if (videoStreamRef.current) {
        videoStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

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
          <button
            type="button"
            className={`pill-btn ${showLiveVideo ? "active" : ""}`}
            style={{ marginLeft: "auto" }}
            onClick={() => setShowLiveVideo((v) => !v)}
            title="Watch the playing video window live inside the notch"
          >
            {showLiveVideo ? <EyeOff size={12} /> : <Video size={12} />}
            <span>{showLiveVideo ? "Hide Video" : likelyVideo ? "Watch Video" : "Live Video"}</span>
          </button>
        </div>
      )}

      {showLiveVideo && (
        <div className="card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 600 }}>
              <Eye size={12} color="var(--accent)" /> Live Video Preview
            </span>
            {videoSources.length > 0 && (
              <select
                className="text-input"
                style={{ fontSize: 10.5, padding: "2px 6px", maxWidth: 260 }}
                value={pickedSourceId}
                onChange={(e) => setPickedSourceId(e.target.value)}
              >
                {videoSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {videoErr ? (
            <div style={{ fontSize: 11, color: "#fb7185" }}>{videoErr}</div>
          ) : (
            <video
              ref={videoElRef}
              autoPlay
              muted
              playsInline
              style={{
                width: "100%",
                height: 150,
                objectFit: "contain",
                background: "#020408",
                borderRadius: 10,
              }}
            />
          )}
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

      {/* LIVE 48-BAND WASAPI AUDIO SPECTRUM (GPU scaleY, zero re-renders) */}
      <AudioSpectrum playing={active.playing} />
    </div>
  );
};

export default MediaModule;
