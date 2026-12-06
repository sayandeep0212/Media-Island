import React, { useEffect, useRef, useState } from "react";
import { Bot, Mic, MicOff, RefreshCw, Send, Settings, Sparkles, Trash2 } from "lucide-react";
import { computeQuotaView } from "../../shared/ai-quota";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export const AssistantModule: React.FC<{ settings: any }> = ({ settings }) => {
  const [messages, setMessages] = useState<any[]>([]);
  const [quota, setQuota] = useState<any>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refreshingQuota, setRefreshingQuota] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [voiceErr, setVoiceErr] = useState("");

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.island.assistantGetHistory().then(setMessages);
    window.island.assistantGetQuota().then(setQuota);
    const u1 = window.island.on("assistant:changed", setMessages);
    const u2 = window.island.on("assistant:quota-changed", setQuota);
    return () => {
      u1();
      u2();
    };
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    if (!recording) {
      if (recTimerRef.current) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      setRecordSec(0);
      return;
    }
    recTimerRef.current = window.setInterval(() => {
      setRecordSec((s) => {
        if (s >= 19 && mediaRecRef.current?.state === "recording") {
          mediaRecRef.current.stop();
          setRecording(false);
        }
        return s + 1;
      });
    }, 1000);
    return () => {
      if (recTimerRef.current) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
    };
  }, [recording]);

  const hasGroq = Boolean(settings?.groqApiKey?.trim());
  const hasGemini = Boolean(settings?.geminiApiKey?.trim());
  const hasAnyKey = hasGroq || hasGemini;

  const groqView = computeQuotaView(quota?.groq, "Groq", nowMs);
  const geminiView = computeQuotaView(quota?.gemini, "Gemini", nowMs);

  const submitPrompt = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) return;
    setInput("");
    setSending(true);
    setVoiceErr("");
    try {
      await window.island.assistantSend({ prompt: clean });
    } finally {
      setSending(false);
    }
  };

  const refreshQuota = async () => {
    if (refreshingQuota) return;
    setRefreshingQuota(true);
    try {
      const next = await window.island.assistantRefreshQuota();
      setQuota(next);
    } finally {
      setRefreshingQuota(false);
    }
  };

  const toggleRecording = async () => {
    setVoiceErr("");
    if (recording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/ogg")
        ? "audio/ogg"
        : "";
      const rec = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      const actualMime = rec.mimeType || mimeType || "audio/webm";
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: actualMime });
        if (blob.size < 350) {
          setVoiceErr("Recording was too short. Hold Mic and speak clearly.");
          return;
        }
        setSending(true);
        try {
          const buf = await blob.arrayBuffer();
          await window.island.assistantSend({
            audioBase64: arrayBufferToBase64(buf),
            audioMime: actualMime.split(";")[0],
          });
        } finally {
          setSending(false);
        }
      };
      mediaRecRef.current = rec;
      rec.start(250);
      setRecording(true);
    } catch (err: any) {
      setVoiceErr(err?.message || "Microphone unavailable or denied in Windows privacy settings.");
      setRecording(false);
    }
  };

  return (
    <div
      data-keep-open={recording || sending ? "true" : undefined}
      style={{ display: "flex", flexDirection: "column", gap: 7, height: "100%" }}
    >
      {/* Top status + provider failover header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--muted)" }}>
          <Sparkles size={12} color="var(--accent)" />
          <span>
            {hasGroq && hasGemini
              ? `Failover: ${settings?.aiPrimaryProvider === "gemini" ? "Gemini -> Groq" : "Groq -> Gemini"}`
              : hasGroq
              ? "Provider: Groq"
              : hasGemini
              ? "Provider: Gemini"
              : "No API keys configured"}
          </span>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {hasAnyKey && (
            <button
              type="button"
              className="pill-btn"
              title="Refresh Groq & Gemini quota"
              onClick={refreshQuota}
              disabled={refreshingQuota}
            >
              <RefreshCw size={11} />
              <span>{refreshingQuota ? "..." : "Quota"}</span>
            </button>
          )}
          {!hasAnyKey && (
            <button
              type="button"
              className="pill-btn active"
              onClick={() => window.island.openSettings("ai")}
            >
              <Settings size={11} /> Add Keys
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              className="pill-btn"
              onClick={() => window.island.assistantClear().then(setMessages)}
            >
              <Trash2 size={11} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Live Groq & Gemini Quota Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        {[groqView, geminiView].map((q) => (
          <div
            key={q.label}
            className="card"
            style={{
              padding: "6px 9px",
              display: "flex",
              flexDirection: "column",
              gap: 3,
              borderColor: q.isLimited ? "rgba(244,63,94,0.45)" : undefined,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 10.5 }}>
              <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 4 }}>
                {q.label}
                {q.model && (
                  <span style={{ fontSize: 9, fontWeight: 500, color: "var(--muted)", maxWidth: 90, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {q.model.split("/").pop()}
                  </span>
                )}
              </span>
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
            <div style={{ height: 4, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
              <div
                style={{
                  width: `${q.configured ? q.remainingPct : 0}%`,
                  height: "100%",
                  background: q.isLimited ? "#f43f5e" : "var(--accent)",
                  transition: "width 200ms ease",
                }}
              />
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 9.5, color: "var(--muted)", gap: 6 }}>
              <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {q.reqText}
              </span>
              <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>{q.resetText}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Chat Transcript */}
      <div
        className="card"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 7,
          padding: 9,
        }}
      >
        {messages.length === 0 ? (
          <div style={{ margin: "auto", textAlign: "center", display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
            <Bot size={22} color="var(--accent)" />
            <div style={{ fontSize: 12, fontWeight: 600 }}>
              Chat or tap Mic to command your PC
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
              {[
                "Open Spotify",
                "Open VS Code",
                "Pause music",
                "Set volume 50%",
                "Start 25m focus",
              ].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  className="pill-btn"
                  onClick={() => submitPrompt(sample)}
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              style={{
                alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                maxWidth: "85%",
                background:
                  m.role === "user" ? "var(--accent-soft)" : "rgba(255,255,255,0.06)",
                border:
                  m.role === "user"
                    ? "1px solid var(--accent-border)"
                    : "1px solid rgba(255,255,255,0.09)",
                borderRadius: 12,
                padding: "7px 10px",
                fontSize: 12,
                lineHeight: 1.4,
              }}
            >
              <div>{m.text}</div>
              {(m.actionsExecuted?.length > 0 || m.providerUsed || m.failoverNotice || m.inputMode === "voice") && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4, alignItems: "center" }}>
                  {m.actionsExecuted?.map((a: string, i: number) => (
                    <span
                      key={i}
                      style={{
                        fontSize: 10,
                        padding: "2px 6px",
                        borderRadius: 6,
                        background: "rgba(16,185,129,0.18)",
                        color: "#34d399",
                      }}
                    >
                      {a}
                    </span>
                  ))}
                  {m.providerUsed && (
                    <span style={{ fontSize: 9.5, color: "var(--muted)" }}>
                      via {m.providerUsed}
                      {m.inputMode === "voice" ? " · voice" : ""}
                      {m.source === "mobile" ? " · phone" : ""}
                    </span>
                  )}
                  {m.failoverNotice && (
                    <span style={{ fontSize: 9.5, color: "#fbbf24" }}>
                      {m.failoverNotice}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={listEndRef} />
      </div>

      {voiceErr && <div style={{ fontSize: 10.5, color: "var(--danger)" }}>{voiceErr}</div>}

      {/* Voice + Chat Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitPrompt(input);
        }}
        style={{ display: "flex", gap: 6, alignItems: "center" }}
      >
        <button
          type="button"
          className={`btn-icon ${recording ? "pill-btn active" : ""}`}
          style={{
            minWidth: recording ? 64 : 34,
            height: 32,
            borderRadius: 10,
            background: recording ? "rgba(244,63,94,0.28)" : undefined,
            borderColor: recording ? "rgba(244,63,94,0.55)" : undefined,
            color: recording ? "#fb7185" : undefined,
            gap: 4,
            padding: recording ? "0 8px" : undefined,
            fontSize: 11,
            fontWeight: 600,
          }}
          title={recording ? "Stop voice recording & send" : "Speak voice command"}
          onClick={toggleRecording}
          disabled={sending}
        >
          {recording ? <MicOff size={14} /> : <Mic size={15} />}
          {recording && <span>0:{String(recordSec).padStart(2, "0")}</span>}
        </button>

        <input
          className="text-input"
          style={{ flex: 1 }}
          placeholder={
            sending
              ? "Thinking..."
              : recording
              ? "Listening... click Mic to send"
              : "Ask a question or say 'open chrome'..."
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
        />

        <button
          type="submit"
          className="pill-btn active"
          style={{ height: 32, padding: "0 12px" }}
          disabled={sending || !input.trim()}
        >
          <Send size={13} />
        </button>
      </form>
    </div>
  );
};

export default AssistantModule;
