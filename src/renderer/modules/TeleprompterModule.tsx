import React, { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Edit3,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";

const DEFAULT_SCRIPT = [
  "Hi everyone, and thanks for joining.",
  "Today I want to show you what we shipped this week.",
  "Media Island now includes a local Doc & PDF Converter.",
  "You can also capture screenshots or record your screen right from the notch.",
  "Let's walk through the live updates step by step.",
].join("\n");

const LS_SCRIPT_KEY = "mi_teleprompter_script_v1";
const LS_WPM_KEY = "mi_teleprompter_wpm_v1";

function fmtSec(totalSec: number): string {
  const abs = Math.max(0, Math.round(Math.abs(totalSec)));
  const m = Math.floor(abs / 60);
  const s = String(abs % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export const TeleprompterModule: React.FC = () => {
  const [scriptText, setScriptText] = useState(() => {
    try {
      return localStorage.getItem(LS_SCRIPT_KEY) || DEFAULT_SCRIPT;
    } catch {
      return DEFAULT_SCRIPT;
    }
  });
  const [wpm, setWpm] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(LS_WPM_KEY) || 150);
      return Number.isFinite(saved) && saved >= 60 ? saved : 150;
    } catch {
      return 150;
    }
  });
  const [lineIdx, setLineIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hideInShares, setHideInShares] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(scriptText);

  const lines = useMemo(() => {
    const split = scriptText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return split.length > 0 ? split : ["Add lines to your teleprompter script..."];
  }, [scriptText]);

  const clampedIdx = Math.min(lines.length - 1, Math.max(0, lineIdx));

  // Total estimated duration in seconds based on word count & WPM
  const lineDurationsSec = useMemo(() => {
    return lines.map((l) => {
      const words = Math.max(1, l.split(/\s+/).filter(Boolean).length);
      return Math.max(1.2, (words / wpm) * 60);
    });
  }, [lines, wpm]);

  const totalDurationSec = useMemo(
    () => lineDurationsSec.reduce((a, b) => a + b, 0),
    [lineDurationsSec]
  );

  const elapsedSec = useMemo(
    () => lineDurationsSec.slice(0, clampedIdx).reduce((a, b) => a + b, 0),
    [lineDurationsSec, clampedIdx]
  );

  const remainingSec = Math.max(0, totalDurationSec - elapsedSec);

  useEffect(() => {
    try {
      localStorage.setItem(LS_WPM_KEY, String(wpm));
    } catch {
      // ignore
    }
  }, [wpm]);

  useEffect(() => {
    window.island.setContentProtection(hideInShares).catch(() => {});
  }, [hideInShares]);

  useEffect(() => {
    if (!playing) return;
    if (clampedIdx >= lines.length - 1) {
      setPlaying(false);
      return;
    }
    const ms = Math.round((lineDurationsSec[clampedIdx] || 2.5) * 1000);
    const t = window.setTimeout(() => {
      setLineIdx((i) => Math.min(lines.length - 1, i + 1));
    }, ms);
    return () => window.clearTimeout(t);
  }, [playing, clampedIdx, lines.length, lineDurationsSec]);

  if (editing) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8, height: "100%" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Edit Teleprompter Script</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="pill-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="pill-btn active"
              onClick={() => {
                const next = draft.trim() || DEFAULT_SCRIPT;
                setScriptText(next);
                try {
                  localStorage.setItem(LS_SCRIPT_KEY, next);
                } catch {}
                setLineIdx(0);
                setEditing(false);
              }}
            >
              Save Script
            </button>
          </div>
        </div>
        <textarea
          className="text-input"
          style={{ flex: 1, resize: "none", lineHeight: 1.55, fontSize: 12.5 }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="One sentence or line per row..."
        />
      </div>
    );
  }

  const currentLine = lines[clampedIdx];
  const nextLine = lines[clampedIdx + 1] || "";
  const afterNextLine = lines[clampedIdx + 2] || "";

  return (
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%", gap: 8 }}>
      {/* HEADER */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ fontSize: 13.5, fontWeight: 700 }}>Teleprompter</div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 11.5, color: "var(--muted)" }}>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer" }}>
            <span>Hide in shares</span>
            <button
              type="button"
              role="switch"
              aria-checked={hideInShares}
              onClick={() => setHideInShares((v) => !v)}
              style={{
                width: 34,
                height: 18,
                borderRadius: 999,
                border: "none",
                background: hideInShares ? "#f8fafc" : "rgba(255,255,255,0.2)",
                position: "relative",
                cursor: "pointer",
                transition: "background 150ms ease",
              }}
            >
              <span
                style={{
                  position: "absolute",
                  top: 2,
                  left: hideInShares ? 18 : 2,
                  width: 14,
                  height: 14,
                  borderRadius: 99,
                  background: hideInShares ? "#0f172a" : "#ffffff",
                  transition: "left 150ms ease",
                }}
              />
            </button>
          </label>
          <span>
            Line {clampedIdx + 1} of {lines.length}
          </span>
        </div>
      </div>

      {/* PROMPTER VIEWPORT */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          gap: 10,
          padding: "4px 20px",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            paddingBottom: 6,
            borderBottom: "1px solid rgba(255,255,255,0.22)",
          }}
        >
          <span
            style={{
              width: 3,
              height: 24,
              borderRadius: 99,
              background: "#facc15",
              flexShrink: 0,
            }}
          />
          <span style={{ fontSize: 19, fontWeight: 700, color: "#ffffff", lineHeight: 1.3 }}>
            {currentLine}
          </span>
        </div>

        {nextLine && (
          <div style={{ fontSize: 14, color: "rgba(255,255,255,0.52)", maxWidth: 460 }}>
            {nextLine}
          </div>
        )}
        {afterNextLine && (
          <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.28)", maxWidth: 420 }}>
            {afterNextLine}
          </div>
        )}
      </div>

      {/* CONTROLS & SCRUBBER */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div
              className="pill-btn"
              style={{ padding: "3px 6px", gap: 2, background: "rgba(255,255,255,0.06)" }}
            >
              <button
                type="button"
                className="btn-icon"
                style={{ width: 24, height: 24, background: "transparent" }}
                onClick={() => {
                  setPlaying(false);
                  setLineIdx(0);
                }}
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 24, height: 24, background: "transparent" }}
                onClick={() => setLineIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronUp size={14} />
              </button>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 24, height: 24, background: "transparent" }}
                onClick={() => setLineIdx((i) => Math.min(lines.length - 1, i + 1))}
              >
                <ChevronDown size={14} />
              </button>
            </div>

            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                if (!playing && clampedIdx >= lines.length - 1) setLineIdx(0);
                setPlaying((p) => !p);
              }}
              style={{
                background: "#f8fafc",
                color: "#090b10",
                borderColor: "#f8fafc",
                fontWeight: 700,
                padding: "6px 14px",
              }}
            >
              {playing ? <Pause size={13} /> : <Play size={13} fill="#090b10" />}
              {playing ? "Pause" : "Start"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div className="pill-btn" style={{ padding: "3px 8px", gap: 8 }}>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 22, height: 22, background: "transparent" }}
                onClick={() => setWpm((v) => Math.max(60, v - 15))}
              >
                -
              </button>
              <div style={{ textAlign: "center", lineHeight: 1.05 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>{wpm}</div>
                <div style={{ fontSize: 8.5, color: "var(--muted)" }}>WPM</div>
              </div>
              <button
                type="button"
                className="btn-icon"
                style={{ width: 22, height: 22, background: "transparent" }}
                onClick={() => setWpm((v) => Math.min(360, v + 15))}
              >
                +
              </button>
            </div>

            <button
              type="button"
              className="btn-icon"
              style={{ width: 32, height: 32, borderRadius: 999 }}
              title="Edit script"
              onClick={() => {
                setPlaying(false);
                setDraft(scriptText);
                setEditing(true);
              }}
            >
              <Edit3 size={13} />
            </button>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 10.5, color: "var(--muted)" }}>
          <span>{fmtSec(elapsedSec)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, lines.length - 1)}
            value={clampedIdx}
            onChange={(e) => {
              setPlaying(false);
              setLineIdx(Number(e.target.value));
            }}
            style={{ flex: 1, accentColor: "#f8fafc", cursor: "pointer" }}
          />
          <span>-{fmtSec(remainingSec)}</span>
        </div>
      </div>
    </div>
  );
};

export default TeleprompterModule;
