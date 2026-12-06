import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  Bot,
  Camera,
  Clipboard,
  Cpu,
  Download,
  Lock,
  Mic,
  MicOff,
  Moon,
  Music2,
  Pause,
  Play,
  Power,
  QrCode,
  Repeat,
  RotateCw,
  Send,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { interpolatePlaybackPosition } from "@shared/media-ranking";
import { computeQuotaView } from "@shared/ai-quota";
import { extractPairingKeyFromUrl, loadPairingConfig, RemoteTransport } from "./transport";

type MobileTab = "media" | "system" | "ai" | "tools" | "drop";

const VALID_TABS: MobileTab[] = ["media", "system", "ai", "tools", "drop"];

function getInitialTab(): MobileTab {
  const params = new URLSearchParams(window.location.search);
  const q = (params.get("tab") || "").toLowerCase() as MobileTab;
  if (VALID_TABS.includes(q)) return q;
  const hash = window.location.hash.replace(/^#\/?/, "").toLowerCase() as MobileTab;
  if (VALID_TABS.includes(hash)) return hash;
  const seg = window.location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase() as MobileTab;
  if (VALID_TABS.includes(seg)) return seg;
  return "media";
}

function toArray<T = any>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (val && typeof val === "object") return Object.values(val) as T[];
  return [];
}

class TabErrorBoundary extends React.Component<
  { tabKey: string; children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { tabKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(err: Error) {
    return { error: err?.message || "Unexpected render error" };
  }
  componentDidUpdate(prevProps: { tabKey: string }) {
    if (prevProps.tabKey !== this.props.tabKey && this.state.error) {
      this.setState({ error: null });
    }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#fb7185" }}>
            View recovered from an error
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{this.state.error}</div>
          <button
            type="button"
            className="m-pill active"
            style={{ alignSelf: "flex-start" }}
            onClick={() => this.setState({ error: null })}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export const MobileApp: React.FC = () => {
  const [tab, setTab] = useState<MobileTab>(getInitialTab);
  const [state, setState] = useState<any>(null);
  const [fftBands, setFftBands] = useState<number[]>(() => new Array(32).fill(0));
  const [connStatus, setConnStatus] = useState<{
    mode: "lan" | "cloud" | "disconnected";
    label: string;
    error?: string;
  }>({ mode: "disconnected", label: "Connecting..." });
  const [showPairModal, setShowPairModal] = useState(false);
  const [scanningQr, setScanningQr] = useState(false);
  const [roomDraft, setRoomDraft] = useState("");
  const [lanDraft, setLanDraft] = useState("");
  const [keyDraft, setKeyDraft] = useState("");
  const [stickers, setStickers] = useState<any[]>([]);
  const [clipInput, setClipInput] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [uploadMsg, setUploadMsg] = useState("");
  const [posSec, setPosSec] = useState(0);
  const [volDraft, setVolDraft] = useState<number | null>(null);
  const [glowDraft, setGlowDraft] = useState<number | null>(null);
  const [confirmPower, setConfirmPower] = useState<"restart" | "shutdown" | null>(null);
  const [capturingShot, setCapturingShot] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiRecording, setAiRecording] = useState(false);
  const [aiRecordSec, setAiRecordSec] = useState(0);
  const [aiVoiceErr, setAiVoiceErr] = useState("");
  const [refreshingQuota, setRefreshingQuota] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const transportRef = useRef<RemoteTransport | null>(null);
  const volThrottleRef = useRef<number | null>(null);
  const latestVolRef = useRef<number>(50);
  const glowThrottleRef = useRef<number | null>(null);
  const latestGlowRef = useRef<number>(100);
  const aiEndRef = useRef<HTMLDivElement | null>(null);
  const qrRegionId = "qr-reader-region";

  useEffect(() => {
    const initial = loadPairingConfig();
    setRoomDraft(initial.room);
    setLanDraft(initial.lanUrl);
    setKeyDraft(initial.pairingKey);

    const transport = new RemoteTransport(
      initial,
      (s) => setState(s),
      (bands) => setFftBands(bands.slice(0, 32)),
      (st) => setConnStatus(st)
    );
    transportRef.current = transport;
    transport.connect();

    if (!initial.room && !initial.lanUrl) {
      setShowPairModal(true);
    }

    // Lazy fetch stickers catalog matching Desktop app
    fetch("./stickers-catalog.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((json) => setStickers(Array.isArray(json) ? json : json?.stickers || []))
      .catch(() => {});

    return () => transport.disconnect();
  }, []);

  useEffect(() => {
    const accent = state?.accentColor || "#22d3ee";
    document.documentElement.style.setProperty("--accent", accent);
    document.documentElement.style.setProperty("--accent-soft", `${accent}2c`);
    document.documentElement.style.setProperty("--accent-border", `${accent}66`);
  }, [state?.accentColor]);

  useEffect(() => {
    if (state?.activeMedia) {
      setPosSec(interpolatePlaybackPosition(state.activeMedia));
    }
    if (tab !== "media" || !state?.activeMedia?.playing) return;
    const timer = window.setInterval(() => {
      if (state?.activeMedia) {
        setPosSec(interpolatePlaybackPosition(state.activeMedia));
      }
    }, 350);
    return () => window.clearInterval(timer);
  }, [tab, state?.activeMedia]);

  useEffect(() => {
    if (tab !== "ai") return;
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [tab]);

  useEffect(() => {
    if (!aiRecording) {
      setAiRecordSec(0);
      return;
    }
    const t = window.setInterval(() => {
      setAiRecordSec((s) => {
        if (s >= 19 && mediaRecRef.current?.state === "recording") {
          mediaRecRef.current.stop();
          setAiRecording(false);
        }
        return s + 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [aiRecording]);

  const send = useCallback(
    (cmd: string, extra?: Record<string, unknown>) =>
      transportRef.current?.sendCommand(cmd, extra),
    []
  );

  const handleVolumeSlide = (nextVal: number) => {
    setVolDraft(nextVal);
    latestVolRef.current = nextVal;
    if (!volThrottleRef.current) {
      volThrottleRef.current = window.setTimeout(() => {
        volThrottleRef.current = null;
        void send("setVolume", { value: latestVolRef.current });
      }, 65);
    }
  };

  const commitVolumeSlide = () => {
    if (volThrottleRef.current) {
      window.clearTimeout(volThrottleRef.current);
      volThrottleRef.current = null;
    }
    if (volDraft !== null) {
      void send("setVolume", { value: volDraft });
      setVolDraft(null);
    }
  };

  const startQrScanner = async () => {
    setScanningQr(true);
    setTimeout(async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        const scanner = new Html5Qrcode(qrRegionId);
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: 220 },
          (decoded) => {
            try {
              const url = new URL(decoded);
              const r = url.searchParams.get("room") || "";
              const l = url.searchParams.get("lan") || "";
              const k = extractPairingKeyFromUrl(url);
              if (r || l || k) {
                setRoomDraft(r);
                setLanDraft(l);
                if (k) setKeyDraft(k);
                transportRef.current?.updateConfig({
                  room: r,
                  lanUrl: l,
                  ...(k ? { pairingKey: k } : {}),
                  token: "",
                });
                scanner.stop().catch(() => {});
                setScanningQr(false);
                setShowPairModal(false);
              }
            } catch {
              // raw room code fallback
              if (decoded.trim().length >= 6) {
                setRoomDraft(decoded.trim());
                transportRef.current?.updateConfig({ room: decoded.trim(), token: "" });
                scanner.stop().catch(() => {});
                setScanningQr(false);
                setShowPairModal(false);
              }
            }
          },
          () => {}
        );
      } catch {
        setScanningQr(false);
      }
    }, 100);
  };

  const activeMedia = state?.activeMedia;
  const sys = state?.system;
  const pom = state?.timersSummary?.pomodoro;
  const sessions = toArray(state?.sessions);
  const audioDevices = toArray(state?.audioDevices);
  const pinnedApps = toArray(state?.pinnedApps);
  const dropOffers = toArray(state?.dropOffers);
  const aiChat = toArray(state?.aiChat);
  const groqQ = useMemo(
    () => computeQuotaView(state?.aiQuota?.groq, "Groq", nowMs),
    [state?.aiQuota?.groq, nowMs]
  );
  const geminiQ = useMemo(
    () => computeQuotaView(state?.aiQuota?.gemini, "Gemini", nowMs),
    [state?.aiQuota?.gemini, nowMs]
  );
  const currentStickerObj = useMemo(
    () => stickers.find((s) => s.id === state?.currentSticker) ?? stickers[0],
    [stickers, state?.currentSticker]
  );

  useEffect(() => {
    if (tab === "ai") {
      aiEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [tab, aiChat.length]);

  const submitAiText = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || aiBusy) return;
    setAiVoiceErr("");
    setAiBusy(true);
    try {
      await send("aiCommand", { value: { prompt: clean } });
    } catch (err: any) {
      setAiVoiceErr(err?.message || "Failed to send command.");
    } finally {
      setAiBusy(false);
    }
  };

  const toggleMobileVoice = async () => {
    setAiVoiceErr("");
    if (aiRecording && speechRecRef.current) {
      try { speechRecRef.current.stop(); } catch {}
      speechRecRef.current = null;
      setAiRecording(false);
      return;
    }
    if (aiRecording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setAiRecording(false);
      return;
    }

    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
        const rec = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
        const actualMime = rec.mimeType || mimeType || "audio/webm";
        audioChunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunksRef.current, { type: actualMime });
          if (blob.size < 350) {
            setAiVoiceErr("Voice clip too short. Tap Mic, speak, then tap again.");
            return;
          }
          setAiBusy(true);
          try {
            const buf = await blob.arrayBuffer();
            await send("aiCommand", {
              value: {
                prompt: "",
                audioBase64: arrayBufferToBase64(buf),
                audioMime: actualMime.split(";")[0],
              },
            });
          } finally {
            setAiBusy(false);
          }
        };
        mediaRecRef.current = rec;
        rec.start(250);
        setAiRecording(true);
        return;
      } catch (err: any) {
        setAiVoiceErr(err?.message || "Mic permission unavailable.");
      }
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const sr = new SpeechRec();
        sr.lang = "en-US";
        sr.interimResults = false;
        sr.maxAlternatives = 1;
        sr.onresult = async (ev: any) => {
          const spoken = ev?.results?.[0]?.[0]?.transcript || "";
          setAiRecording(false);
          speechRecRef.current = null;
          if (spoken.trim()) {
            await submitAiText(spoken.trim());
          }
        };
        sr.onerror = (ev: any) => {
          setAiRecording(false);
          speechRecRef.current = null;
          setAiVoiceErr(
            ev?.error === "not-allowed"
              ? "Allow microphone permission in browser (use https://media-island.web.app)."
              : `Voice error: ${ev?.error || "unavailable"}`
          );
        };
        sr.onend = () => {
          setAiRecording(false);
          speechRecRef.current = null;
        };
        speechRecRef.current = sr;
        sr.start();
        setAiRecording(true);
        return;
      } catch {
        setAiRecording(false);
      }
    }

    if (!window.isSecureContext) {
      setAiVoiceErr("Voice mic requires HTTPS. Open https://media-island.web.app to use voice commands.");
    } else {
      setAiVoiceErr("Microphone not supported or permission denied on this browser.");
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="mobile-app">
      {/* HEADER */}
      <header
        className="m-card"
        style={{
          padding: "10px 14px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          {currentStickerObj?.svg && (
            <span
              style={{ width: 24, height: 24, display: "inline-flex" }}
              dangerouslySetInnerHTML={{ __html: currentStickerObj.svg }}
            />
          )}
          <div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Media Island</div>
            <div style={{ fontSize: 11, color: connStatus.error ? "var(--danger)" : "var(--muted)" }}>
              {connStatus.label}
            </div>
          </div>
        </div>
        <button type="button" className="m-pill" onClick={() => setShowPairModal(true)}>
          <QrCode size={14} /> Pair
        </button>
      </header>

      <TabErrorBoundary tabKey={tab}>
      <AnimatePresence mode="wait" initial={false}>
      {/* SCREEN 1: MEDIA */}
      {tab === "media" && (
        <motion.div
          key="tab-media"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          {sessions.length > 1 && (
            <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2 }}>
              {sessions.map((s: any) => (
                <button
                  key={s.sessionId}
                  type="button"
                  className={`m-pill ${activeMedia?.sessionId === s.sessionId ? "active" : ""}`}
                  style={{ flexShrink: 0 }}
                  onClick={() => send("selectSource", { value: s.sessionId })}
                >
                  {s.appName}
                </button>
              ))}
            </div>
          )}

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
            <div style={{ position: "relative" }}>
              {activeMedia?.artDataUrl ? (
                <img
                  src={activeMedia.artDataUrl}
                  alt=""
                  className={`m-vinyl ${activeMedia.playing ? "" : "paused"}`}
                  style={{
                    width: 170,
                    height: 170,
                    borderRadius: 999,
                    objectFit: "cover",
                    border: "3px solid var(--accent-border)",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 170,
                    height: 170,
                    borderRadius: 999,
                    background: "rgba(255,255,255,0.06)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Music2 size={46} color="var(--muted)" />
                </div>
              )}
            </div>

            <div style={{ textAlign: "center", width: "100%" }}>
              <div style={{ fontSize: 17, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {activeMedia?.title || "Nothing Playing"}
              </div>
              <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 3 }}>
                {activeMedia?.artist || "Play audio anywhere on your PC"}
              </div>
            </div>

            {activeMedia && (
              <div style={{ width: "100%", display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                  {activeMedia.isLive ? "LIVE" : fmtTime(posSec)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={activeMedia.durationSec || 100}
                  value={Math.min(activeMedia.durationSec || 100, posSec)}
                  disabled={activeMedia.isLive || !activeMedia.durationSec}
                  onChange={(e) => send("seek", { value: Number(e.target.value), sessionId: activeMedia.sessionId })}
                  style={{ flex: 1, accentColor: state?.accentColor || "#22d3ee" }}
                />
                <span style={{ fontSize: 11, color: "var(--muted)" }}>
                  {activeMedia.isLive ? "--:--" : fmtTime(activeMedia.durationSec || 0)}
                </span>
              </div>
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14 }}>
              <button
                type="button"
                className="m-pill"
                onClick={() =>
                  send("shuffle", {
                    value: !(activeMedia?.shuffleActive ?? false),
                    sessionId: activeMedia?.sessionId,
                  })
                }
              >
                <Shuffle size={15} />
              </button>
              <button
                type="button"
                className="m-pill"
                onClick={() => send("prev", { sessionId: activeMedia?.sessionId })}
              >
                <SkipBack size={18} />
              </button>
              <button
                type="button"
                onClick={() => send("playpause", { sessionId: activeMedia?.sessionId })}
                style={{
                  width: 58,
                  height: 58,
                  borderRadius: 999,
                  border: "none",
                  background: "var(--accent)",
                  color: "#05070b",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                {activeMedia?.playing ? <Pause size={24} /> : <Play size={24} />}
              </button>
              <button
                type="button"
                className="m-pill"
                onClick={() => send("next", { sessionId: activeMedia?.sessionId })}
              >
                <SkipForward size={18} />
              </button>
              <button
                type="button"
                className="m-pill"
                onClick={() =>
                  send("repeat", {
                    value: activeMedia?.repeatMode === "track" ? "none" : "track",
                    sessionId: activeMedia?.sessionId,
                  })
                }
              >
                <Repeat size={15} />
              </button>
            </div>

            {/* LIVE FFT BAR STRIP (GPU scaleY) */}
            <div style={{ width: "100%", height: 34, display: "flex", alignItems: "flex-end", gap: 2.5 }}>
              {fftBands.map((amp, i) => {
                const scale = activeMedia?.playing ? Math.max(0.1, Math.min(1, amp)) : 0.08;
                return (
                  <div
                    key={i}
                    style={{
                      flex: 1,
                      height: "100%",
                      transformOrigin: "bottom",
                      transform: `scaleY(${scale.toFixed(3)})`,
                      background: "var(--accent)",
                      borderRadius: 4,
                      opacity: activeMedia?.playing ? 0.85 : 0.25,
                      transition: "transform 65ms linear",
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Theme, Idle Notch Style & StickItUpX Stickers</div>

            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {[
                { id: "sticker", label: "Stickers" },
                { id: "eyes", label: "Eyes" },
                { id: "wave", label: "Wave" },
                { id: "clock", label: "Clock" },
                { id: "none", label: "Minimal" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`m-pill ${(state?.idleStyle || "eyes") === m.id ? "active" : ""}`}
                  style={{ padding: "4px 10px", fontSize: 11.5 }}
                  onClick={() => send("setIdleStyle", { value: m.id })}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              {["#22d3ee", "#a855f7", "#f43f5e", "#10b981", "#f59e0b", "#3b82f6"].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => send("setAccentColor", { value: hex })}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 99,
                    background: hex,
                    border: state?.accentColor === hex ? "2px solid #fff" : "none",
                  }}
                />
              ))}
            </div>

            {stickers.length > 0 && (
              <>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className={`m-pill ${state?.currentSticker === "random" || state?.currentSticker === "auto" ? "active" : ""}`}
                    style={{ fontSize: 11.5 }}
                    onClick={() => {
                      send("setIdleStyle", { value: "sticker" });
                      send("setSticker", { value: "random" });
                    }}
                  >
                    <Shuffle size={12} /> Random (Auto 30s)
                  </button>
                  <button
                    type="button"
                    className="m-pill"
                    style={{ fontSize: 11.5 }}
                    onClick={() => {
                      const pick = stickers[Math.floor(Math.random() * stickers.length)];
                      if (pick) {
                        send("setIdleStyle", { value: "sticker" });
                        send("setSticker", { value: pick.id });
                      }
                    }}
                  >
                    <Sparkles size={12} /> Pick Random ({stickers.length})
                  </button>
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", maxHeight: 170, overflowY: "auto", paddingRight: 4 }}>
                  {stickers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`m-pill ${state?.currentSticker === s.id ? "active" : ""}`}
                      style={{ flexShrink: 0, padding: "5px 8px" }}
                      title={s.name}
                      onClick={() => {
                        send("setIdleStyle", { value: "sticker" });
                        send("setSticker", { value: s.id });
                      }}
                    >
                      <span
                        style={{ width: 20, height: 20, display: "inline-flex" }}
                        dangerouslySetInnerHTML={{ __html: s.svg }}
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </motion.div>
      )}

      {/* SCREEN 2: SYSTEM */}
      {tab === "system" && (
        <motion.div
          key="tab-system"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div className="m-card" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, textAlign: "center" }}>
            <div>
              <div style={{ fontSize: 10.5, color: "var(--muted)" }}>CPU</div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{Math.round(sys?.cpuPct ?? 0)}%</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, color: "var(--muted)" }}>RAM</div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>{Math.round(sys?.ramPct ?? 0)}%</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, color: "var(--muted)" }}>{sys?.netType || "Net"}</div>
              <div style={{ fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {sys?.netSsid || (sys?.netLinkMbps ? `${sys.netLinkMbps}M` : "OK")}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, color: "var(--muted)" }}>Battery</div>
              <div style={{ fontSize: 17, fontWeight: 700 }}>
                {sys?.hasBattery && sys.batteryPct >= 0 ? `${Math.round(sys.batteryPct)}%` : "AC"}
              </div>
            </div>
          </div>

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>PC Volume ({Math.round(volDraft ?? sys?.volume ?? 0)}%)</span>
              <button
                type="button"
                className="m-pill"
                onClick={() => send("setMute", { value: !(sys?.muted ?? false) })}
              >
                {sys?.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                <span>{sys?.muted ? "Unmute" : "Mute"}</span>
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={volDraft ?? Math.max(0, sys?.volume ?? 50)}
              onChange={(e) => handleVolumeSlide(Number(e.target.value))}
              onPointerUp={commitVolumeSlide}
              onMouseUp={commitVolumeSlide}
              onTouchEnd={commitVolumeSlide}
              style={{ width: "100%", accentColor: state?.accentColor || "#22d3ee" }}
            />

            {audioDevices.length > 0 && (
              <select
                className="m-input"
                value={audioDevices.find((d: any) => d.isDefault)?.id || ""}
                onChange={(e) => send("setAudioDevice", { value: e.target.value })}
              >
                {audioDevices.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="m-card" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button
              type="button"
              className={`m-pill ${state?.glow?.enabled ? "active" : ""}`}
              onClick={() => send("toggleGlow")}
            >
              <Sparkles size={14} /> Edge Glow
            </button>
            <button
              type="button"
              className={`m-pill ${state?.glow?.sleepBlackout ? "active" : ""}`}
              onClick={() => send("toggleSleepBlackout")}
            >
              <Moon size={14} /> Sleep Blackout
            </button>
            <button type="button" className="m-pill" onClick={() => send("toggleIsland")}>
              <Sliders size={14} /> Toggle PC Notch
            </button>
            <button type="button" className="m-pill" onClick={() => send("lockPc")}>
              <Lock size={14} /> Lock
            </button>
            <button type="button" className="m-pill" onClick={() => send("sleepPc")}>
              <Moon size={14} /> Sleep
            </button>
            <button
              type="button"
              className="m-pill"
              style={{ borderColor: "rgba(245,158,11,0.45)", color: "#fbbf24" }}
              onClick={() => setConfirmPower("restart")}
            >
              <RotateCw size={14} /> Restart
            </button>
            <button
              type="button"
              className="m-pill"
              style={{ borderColor: "rgba(244,63,94,0.45)", color: "#fb7185" }}
              onClick={() => setConfirmPower("shutdown")}
            >
              <Power size={14} /> Shutdown
            </button>
          </div>

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                Edge Glow Color & Opacity ({Math.round(glowDraft ?? state?.glow?.brightness ?? 100)}%)
              </span>
              <input
                type="color"
                aria-label="Custom glow color"
                value={state?.glow?.customColor || "#00f0ff"}
                onChange={(e) =>
                  send("setGlow", { value: { enabled: true, mode: "custom", customColor: e.target.value } })
                }
                style={{ width: 28, height: 24, border: "none", background: "transparent", cursor: "pointer" }}
              />
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {[
                { id: "aurora", label: "Aurora", color: "#00f0ff" },
                { id: "accent", label: "Accent", color: state?.accentColor || "#22d3ee" },
                { id: "cyan", label: "Cyan", color: "#00f0ff" },
                { id: "pink", label: "Pink", color: "#ff2a6d" },
                { id: "sunset", label: "Sunset", color: "#ff8a3d" },
                { id: "emerald", label: "Emerald", color: "#05ffa1" },
                { id: "purple", label: "Purple", color: "#b537f2" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`m-pill ${(state?.glow?.mode || "aurora") === m.id ? "active" : ""}`}
                  style={{ padding: "5px 10px", fontSize: 11.5 }}
                  onClick={() => send("setGlow", { value: { enabled: true, mode: m.id } })}
                >
                  <span
                    style={{
                      width: 9,
                      height: 9,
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
            </div>

            <input
              type="range"
              min={10}
              max={150}
              step={5}
              value={Math.max(10, Math.min(150, glowDraft ?? state?.glow?.brightness ?? 100))}
              onChange={(e) => {
                const next = Number(e.target.value);
                setGlowDraft(next);
                latestGlowRef.current = next;
                if (!glowThrottleRef.current) {
                  glowThrottleRef.current = window.setTimeout(() => {
                    glowThrottleRef.current = null;
                    send("setGlowBrightness", { value: latestGlowRef.current });
                  }, 140);
                }
              }}
              onPointerUp={() => setGlowDraft(null)}
              onTouchEnd={() => setGlowDraft(null)}
              style={{ width: "100%", accentColor: state?.accentColor || "#22d3ee" }}
            />
          </div>

          {confirmPower && (
            <div className="m-card" style={{ borderColor: "var(--danger)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12.5 }}>
                Confirm {confirmPower === "shutdown" ? "Shut Down" : "Restart"} laptop now?
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button type="button" className="m-pill" onClick={() => setConfirmPower(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="m-pill active"
                  style={{ background: "rgba(244,63,94,0.28)", borderColor: "var(--danger)" }}
                  onClick={() => {
                    send(confirmPower === "shutdown" ? "shutdownPc" : "restartPc");
                    setConfirmPower(null);
                  }}
                >
                  Confirm
                </button>
              </div>
            </div>
          )}

          {/* LIVE SCREENSHOT PREVIEW & PHONE DOWNLOAD (NOT SAVED ON PC) */}
          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Laptop Screen Preview</div>
                <div style={{ fontSize: 10.5, color: "var(--muted)" }}>
                  Captured in RAM only (not saved to laptop)
                </div>
              </div>
              <button
                type="button"
                className="m-pill active"
                onClick={async () => {
                  setCapturingShot(true);
                  await send("captureScreenshot");
                  setTimeout(() => setCapturingShot(false), 1200);
                }}
              >
                <Camera size={14} /> {capturingShot ? "Capturing..." : "Capture"}
              </button>
            </div>

            {state?.screenshotMeta?.previewDataUrl && (
              <>
                <img
                  src={state.screenshotMeta.previewDataUrl}
                  alt="Laptop Screen Preview"
                  style={{
                    width: "100%",
                    borderRadius: 12,
                    border: "1px solid var(--border)",
                  }}
                />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 10.5, color: "var(--muted)" }}>
                    {new Date(state.screenshotMeta.capturedAt).toLocaleTimeString()} ·{" "}
                    {state.screenshotMeta.width}×{state.screenshotMeta.height}
                  </span>
                  <button
                    type="button"
                    className="m-pill active"
                    onClick={() =>
                      transportRef.current?.downloadSignedPath(
                        "/api/screenshot/latest",
                        `media-island-screen-${state.screenshotMeta.id}.jpg`,
                        state.screenshotMeta.previewDataUrl
                      )
                    }
                  >
                    <Download size={13} /> Save to Phone
                  </button>
                </div>
              </>
            )}
          </div>

          {pinnedApps.length > 0 && (
            <div className="m-card">
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>Launch on PC</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {pinnedApps.map((a: any) => (
                  <button
                    key={a.id}
                    type="button"
                    className="m-pill"
                    onClick={() => send("launchPinnedApp", { value: a.id })}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      )}

      {/* SCREEN 3: AI CHAT, VOICE & QUOTA */}
      {tab === "ai" && (
        <motion.div
          key="tab-ai"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
            {/* Live Groq & Gemini Quota Card */}
            <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                  <Sparkles size={14} color="var(--accent)" /> AI Quota & Reset Status
                </span>
                <button
                  type="button"
                  className="m-pill"
                  style={{ padding: "4px 10px", fontSize: 11 }}
                  disabled={refreshingQuota}
                  onClick={async () => {
                    setRefreshingQuota(true);
                    await send("refreshAiQuota");
                    setTimeout(() => setRefreshingQuota(false), 1200);
                  }}
                >
                  <RotateCw size={12} /> {refreshingQuota ? "Checking..." : "Refresh"}
                </button>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {[groqQ, geminiQ].map((q) => (
                  <div
                    key={q.label}
                    style={{
                      background: "rgba(255,255,255,0.03)",
                      border: q.isLimited
                        ? "1px solid rgba(244,63,94,0.45)"
                        : "1px solid var(--border)",
                      borderRadius: 12,
                      padding: "8px 10px",
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5 }}>
                      <strong style={{ fontSize: 12 }}>{q.label}</strong>
                      <span
                        style={{
                          fontWeight: 700,
                          color: !q.configured
                            ? "var(--muted)"
                            : q.isLimited
                            ? "#fb7185"
                            : "var(--accent)",
                        }}
                      >
                        {q.configured ? `${q.remainingPct}% left` : "No key"}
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
                    <div style={{ fontSize: 10, color: "var(--muted)" }}>
                      {q.reqText}
                      {q.configured ? ` (${q.usedPct}% used)` : ""}
                    </div>
                    <div style={{ fontSize: 10, color: q.isLimited ? "#fbbf24" : "var(--muted)" }}>
                      {q.resetText}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* PC Voice & Chat Card */}
            <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8, minHeight: 280 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13.5, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                  <Bot size={15} color="var(--accent)" /> PC Voice & Chat Assistant
                </span>
                <span style={{ fontSize: 10.5, color: "var(--muted)" }}>Groq / Gemini auto-failover</span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 320, overflowY: "auto" }}>
                {aiChat.length === 0 ? (
                  <div style={{ color: "var(--muted)", fontSize: 12, textAlign: "center", padding: "14px 6px", display: "flex", flexDirection: "column", gap: 10 }}>
                    <div>Ask a question or command your laptop by chat or voice.</div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
                      {["Open Spotify", "Take screenshot", "Pause music", "Set volume 50%", "Start 25m focus"].map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          className="m-pill"
                          onClick={() => submitAiText(sample)}
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  aiChat.map((m: any, idx: number) => {
                    const actions = toArray<string>(m?.actionsExecuted);
                    return (
                      <div
                        key={m?.id || idx}
                        style={{
                          alignSelf: m?.role === "user" ? "flex-end" : "flex-start",
                          maxWidth: "85%",
                          background: m?.role === "user" ? "var(--accent-soft)" : "rgba(255,255,255,0.06)",
                          border: m?.role === "user" ? "1px solid var(--accent-border)" : "1px solid var(--border)",
                          borderRadius: 12,
                          padding: "8px 10px",
                          fontSize: 12.5,
                        }}
                      >
                        <div>{String(m?.text ?? "")}</div>
                        {actions.length > 0 && (
                          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                            {actions.map((a, i) => (
                              <span
                                key={i}
                                style={{ fontSize: 10, padding: "2px 6px", borderRadius: 6, background: "rgba(16,185,129,0.2)", color: "#34d399" }}
                              >
                                {String(a)}
                              </span>
                            ))}
                          </div>
                        )}
                        {m?.providerUsed && (
                          <div style={{ fontSize: 9.5, color: "var(--muted)", marginTop: 3 }}>
                            via {m.providerUsed}
                            {m.inputMode === "voice" ? " · voice" : ""}
                            {m.failoverNotice ? ` · ${m.failoverNotice}` : ""}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={aiEndRef} />
              </div>

              {aiVoiceErr && (
                <div style={{ fontSize: 11, color: "#fb7185" }}>{aiVoiceErr}</div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const q = aiInput.trim();
                  if (!q || aiBusy) return;
                  setAiInput("");
                  await submitAiText(q);
                }}
                style={{ display: "flex", gap: 6, marginTop: "auto" }}
              >
                <button
                  type="button"
                  className="m-pill"
                  style={{
                    background: aiRecording ? "rgba(244,63,94,0.25)" : undefined,
                    borderColor: aiRecording ? "var(--danger)" : undefined,
                    color: aiRecording ? "#fb7185" : undefined,
                    flexShrink: 0,
                  }}
                  onClick={toggleMobileVoice}
                  disabled={aiBusy}
                >
                  {aiRecording ? <MicOff size={15} /> : <Mic size={15} />}
                  {aiRecording && <span>0:{String(aiRecordSec).padStart(2, "0")}</span>}
                </button>
                <input
                  className="m-input"
                  placeholder={aiBusy ? "Running on PC..." : aiRecording ? "Listening... tap Mic to send" : "Ask or command PC..."}
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                />
                <button type="submit" className="m-pill active" disabled={aiBusy || !aiInput.trim()}>
                  <Send size={14} />
                </button>
              </form>
            </div>
        </motion.div>
      )}

      {/* SCREEN 4: TOOLS (Timers, Clipboard Push, Notes) */}
      {tab === "tools" && (
        <motion.div
          key="tab-tools"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Focus Timer</span>
              <span style={{ fontSize: 18, fontWeight: 700, color: "var(--accent)" }}>
                {fmtTime(pom?.remainingSec ?? 1500)}
              </span>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="m-pill active"
                onClick={() =>
                  send("timerAction", { value: { kind: "pomodoro", action: pom?.running ? "pause" : "start" } })
                }
              >
                {pom?.running ? "Pause" : "Start Focus"}
              </button>
              <button
                type="button"
                className="m-pill"
                onClick={() => send("timerAction", { value: { kind: "water", action: "addGlass" } })}
              >
                +1 Water ({state?.timersSummary?.water?.glasses || 0}/8)
              </button>
            </div>
          </div>

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              <Clipboard size={13} style={{ marginRight: 5 }} />
              Push Text to PC Clipboard
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="m-input"
                placeholder="Paste URL or snippet..."
                value={clipInput}
                onChange={(e) => setClipInput(e.target.value)}
              />
              <button
                type="button"
                className="m-pill active"
                onClick={() => {
                  if (!clipInput.trim()) return;
                  send("clipboardPush", { value: clipInput.trim() });
                  setClipInput("");
                }}
              >
                Push
              </button>
            </div>
          </div>

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Quick Note to PC</div>
            <input
              className="m-input"
              placeholder="Title..."
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
            />
            <textarea
              className="m-input"
              rows={2}
              placeholder="Write note..."
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
            />
            <button
              type="button"
              className="m-pill active"
              onClick={() => {
                if (!noteBody.trim()) return;
                send("noteCreate", { value: { title: noteTitle, body: noteBody } });
                setNoteTitle("");
                setNoteBody("");
              }}
            >
              Save to PC Notes
            </button>
          </div>
        </motion.div>
      )}

      {/* SCREEN 5: DROP */}
      {tab === "drop" && (
        <motion.div
          key="tab-drop"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Send File to PC (LAN up to 50 MB)</div>
            <label className="m-pill active" style={{ cursor: "pointer", padding: "12px 16px" }}>
              <Upload size={15} /> Choose File from Phone
              <input
                type="file"
                style={{ display: "none" }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file || !transportRef.current) return;
                  setUploadMsg(`Uploading ${file.name}...`);
                  try {
                    await transportRef.current.uploadDropFile(file);
                    setUploadMsg(`Sent ${file.name} to PC Downloads/Media Island Drops!`);
                  } catch (err) {
                    setUploadMsg(err instanceof Error ? err.message : "Upload failed");
                  }
                }}
              />
            </label>
            {uploadMsg && <div style={{ fontSize: 12, color: "var(--accent)" }}>{uploadMsg}</div>}
          </div>

          <div className="m-card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Files Shared From PC</div>
            {dropOffers.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                Drop files inside the PC Drop module to download them here.
              </div>
            ) : (
              dropOffers.map((item: any) => (
                <button
                  key={item.id}
                  type="button"
                  className="m-pill"
                  style={{ justifyContent: "space-between", width: "100%" }}
                  onClick={() =>
                    transportRef.current?.downloadSignedPath(
                      `/api/drop/download/${encodeURIComponent(item.id)}`,
                      item.fileName
                    )
                  }
                >
                  <span>{item.fileName}</span>
                  <Download size={14} />
                </button>
              ))
            )}
          </div>
        </motion.div>
      )}
      </AnimatePresence>
      </TabErrorBoundary>

      {/* PAIR MODAL */}
      {showPairModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.82)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 60,
          }}
        >
          <div className="m-card" style={{ width: "100%", maxWidth: 400, background: "#0d1017", display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 15 }}>Pair Desktop Media Island</strong>
              <button type="button" className="m-pill" onClick={() => setShowPairModal(false)}>
                Close
              </button>
            </div>

            {scanningQr ? (
              <div id={qrRegionId} style={{ width: "100%" }} />
            ) : (
              <button type="button" className="m-pill active" onClick={startQrScanner}>
                <QrCode size={15} /> Scan Desktop QR Code
              </button>
            )}

            {connStatus.error && (
              <div style={{ fontSize: 12, color: "#fb7185", padding: "6px 8px", borderRadius: 8, background: "rgba(244,63,94,0.12)" }}>
                {connStatus.error}
              </div>
            )}

            <input
              className="m-input"
              placeholder="Room ID"
              value={roomDraft}
              onChange={(e) => setRoomDraft(e.target.value)}
            />
            <input
              className="m-input"
              placeholder="E2EE Pairing Key (auto-filled when scanning QR)"
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
            />
            <input
              className="m-input"
              placeholder="LAN URL (e.g. http://192.168.1.10:47890)"
              value={lanDraft}
              onChange={(e) => setLanDraft(e.target.value)}
            />
            <button
              type="button"
              className="m-pill active"
              onClick={() => {
                transportRef.current?.updateConfig({
                  room: roomDraft.trim(),
                  pairingKey: keyDraft.trim(),
                  lanUrl: lanDraft.trim(),
                  token: "",
                });
                setShowPairModal(false);
              }}
            >
              Connect Securely
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION */}
      <nav className="m-nav">
        {(
          [
            { id: "media", label: "Media", Icon: Music2 },
            { id: "system", label: "System", Icon: Cpu },
            { id: "ai", label: "AI", Icon: Bot },
            { id: "tools", label: "Tools", Icon: Wrench },
            { id: "drop", label: "Drop", Icon: Send },
          ] as Array<{ id: MobileTab; label: string; Icon: React.ComponentType<{ size?: number }> }>
        ).map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              className={`m-nav-btn ${active ? "active" : ""}`}
              onClick={() => setTab(id)}
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-pill"
                  transition={{ type: "spring", stiffness: 580, damping: 38, mass: 0.45 }}
                  style={{
                    position: "absolute",
                    inset: "2px 6px",
                    borderRadius: 12,
                    background: "var(--accent-soft)",
                    border: "1px solid var(--accent-border)",
                    zIndex: 0,
                  }}
                />
              )}
              <span style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                <Icon size={18} />
                <span>{label}</span>
              </span>
            </button>
          );
        })}
      </nav>
    </div>
    </MotionConfig>
  );
};
