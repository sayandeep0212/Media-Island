import React, { useEffect, useRef, useState } from "react";
import { Bot, Mic, MicOff, Send, Settings, Sparkles, Trash2 } from "lucide-react";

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
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceErr, setVoiceErr] = useState("");
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.island.assistantGetHistory().then(setMessages);
    return window.island.on("assistant:changed", setMessages);
  }, []);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const hasGroq = Boolean(settings?.groqApiKey?.trim());
  const hasGemini = Boolean(settings?.geminiApiKey?.trim());
  const hasAnyKey = hasGroq || hasGemini;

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
        : "audio/ogg";
      const rec = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 400) return;
        setSending(true);
        try {
          const buf = await blob.arrayBuffer();
          await window.island.assistantSend({
            audioBase64: arrayBufferToBase64(buf),
            audioMime: mimeType,
          });
        } finally {
          setSending(false);
        }
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setVoiceErr("Microphone permission unavailable.");
      setRecording(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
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
        <div style={{ display: "flex", gap: 6 }}>
          {!hasAnyKey && (
            <button
              type="button"
              className="pill-btn active"
              onClick={() => window.island.openSettings("ai")}
            >
              <Settings size={11} /> Add Groq / Gemini Key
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

      <div
        className="card"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: 10,
        }}
      >
        {messages.length === 0 ? (
          <div style={{ margin: "auto", textAlign: "center", display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
            <Bot size={24} color="var(--accent)" />
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>
              Ask anything or command your PC by chat or voice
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
                maxWidth: "84%",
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
              {(m.actionsExecuted?.length > 0 || m.providerUsed || m.failoverNotice) && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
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
                      {m.source === "mobile" ? " (from phone)" : ""}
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

      {voiceErr && <div style={{ fontSize: 11, color: "var(--danger)" }}>{voiceErr}</div>}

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
            width: 34,
            height: 32,
            borderRadius: 10,
            background: recording ? "rgba(244,63,94,0.25)" : undefined,
            color: recording ? "#fb7185" : undefined,
          }}
          title={recording ? "Stop voice recording & send" : "Voice command"}
          onClick={toggleRecording}
          disabled={sending}
        >
          {recording ? <MicOff size={15} /> : <Mic size={15} />}
        </button>

        <input
          className="text-input"
          style={{ flex: 1 }}
          placeholder={sending ? "Thinking..." : recording ? "Listening... click Mic to send" : "Ask a question or say 'open chrome'..."}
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
