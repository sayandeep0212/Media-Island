import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { GlowConfig } from "./types";
import "./styles.css";

function parseHex(hexInput: string): [number, number, number] {
  let hex = (hexInput || "#00f0ff").replace("#", "").trim();
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  const num = parseInt(hex, 16);
  if (Number.isNaN(num)) return [0, 240, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function shadeHex(hex: string, amount: number): string {
  const target = amount >= 0 ? 255 : 0;
  const t = Math.abs(amount);
  const [r, g, b] = parseHex(hex).map((v) => Math.round(v + (target - v) * t));
  return `rgb(${r}, ${g}, ${b})`;
}

const PRESET_COLORS: Record<string, string> = {
  cyan: "#00f0ff",
  pink: "#ff2a6d",
  sunset: "#ff8a3d",
  emerald: "#05ffa1",
  purple: "#b537f2",
};

const GlowOverlay: React.FC = () => {
  const [glow, setGlow] = useState<GlowConfig>({
    enabled: false,
    mode: "aurora",
    customColor: "#00f0ff",
    brightness: 100,
    sleepBlackout: false,
    autoSleepIdleMinutes: 0,
  });
  const [accent, setAccent] = useState("#22d3ee");
  const [locked, setLocked] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    window.island.getSettings().then((s) => {
      if (s?.glow) setGlow(s.glow);
      if (s?.accentColor) setAccent(s.accentColor);
    });
    window.island.getMediaSnapshot?.().then((snap) => {
      setIsPlaying(Boolean(snap?.active?.playing));
    }).catch(() => {});

    const off1 = window.island.on("glow:changed", (next: GlowConfig) => setGlow(next));
    const off2 = window.island.on("settings:changed", (s: any) => {
      if (s?.glow) setGlow(s.glow);
      if (s?.accentColor) setAccent(s.accentColor);
    });
    const off3 = window.island.on("screen-locked", (isLocked: boolean) => setLocked(isLocked));
    const off4 = window.island.on("media:snapshot", (snap: any) => {
      setIsPlaying(Boolean(snap?.active?.playing));
    });
    return () => {
      off1();
      off2();
      off3();
      off4();
    };
  }, []);

  if (locked) return null;

  const b = Math.max(0.1, Math.min(1.5, (glow.brightness ?? 100) / 100));
  const mode = glow.mode || "aurora";
  const depthPx = Math.round(52 + b * 24);
  const haloPx = Math.round(22 + b * 10);
  const overallOpacity = Math.max(0.1, Math.min(1, (isPlaying ? 0.96 : 0.72) * Math.min(1.15, b)));

  const baseColor =
    mode === "accent"
      ? accent
      : mode === "custom"
      ? glow.customColor || "#00f0ff"
      : PRESET_COLORS[mode] || "#00f0ff";

  const edgeColors =
    mode === "aurora"
      ? { top: "#00f0ff", right: "#00d2ff", left: "#b537f2", bottom: "#ff8c00" }
      : { top: baseColor, right: baseColor, left: baseColor, bottom: baseColor };

  const ringGradient =
    mode === "aurora"
      ? "conic-gradient(from 0deg, #b537f2, #00f0ff, #0070f3, #ff8a3d, #ff2a6d, #b537f2)"
      : `conic-gradient(from 0deg, ${baseColor}, ${shadeHex(baseColor, 0.65)}, ${baseColor}, ${shadeHex(baseColor, -0.35)}, ${baseColor})`;

  const makeEdgeGrad = (dir: string, color: string) =>
    `linear-gradient(${dir}, ${hexToRgba(color, 0.95 * b)} 0%, ${hexToRgba(color, 0.45 * b)} 30%, ${hexToRgba(
      color,
      0.11 * b
    )} 65%, transparent 100%)`;

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative", pointerEvents: "none" }}>
      <style>{`
        @keyframes miSpinGlow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes miPulseIdle {
          0%, 100% { filter: brightness(0.92); }
          50% { filter: brightness(1.08); }
        }
        @keyframes miPulseBeat {
          0%, 100% { filter: brightness(0.95) saturate(1.05); }
          50% { filter: brightness(1.22) saturate(1.25); }
        }
      `}</style>

      {glow.sleepBlackout && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "#000000",
            opacity: 0.96,
            transition: "opacity 260ms ease",
          }}
        />
      )}

      {glow.enabled && !glow.sleepBlackout && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            pointerEvents: "none",
            opacity: overallOpacity,
            transition: "opacity 240ms ease",
            animation: isPlaying
              ? "miPulseBeat 2.2s ease-in-out infinite"
              : "miPulseIdle 4.5s ease-in-out infinite",
            transform: "translateZ(0)",
          }}
        >
          {/* Layer 1: Deep multi-side inward perimeter bloom (matches v1 luminosity) */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: depthPx,
              background: makeEdgeGrad("to bottom", edgeColors.top),
            }}
          />
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: depthPx,
              background: makeEdgeGrad("to top", edgeColors.bottom),
            }}
          />
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: 0,
              width: depthPx,
              background: makeEdgeGrad("to right", edgeColors.left),
            }}
          />
          <div
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              right: 0,
              width: depthPx,
              background: makeEdgeGrad("to left", edgeColors.right),
            }}
          />

          {/* Layer 2: Blurred traveling conic neon halo */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              padding: haloPx,
              overflow: "hidden",
              borderRadius: 18,
              WebkitMask:
                "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
              filter: `blur(${Math.round(14 + b * 6)}px) saturate(${(1.25 + b * 0.25).toFixed(2)})`,
              opacity: Math.min(1, 0.92 * b),
            }}
          >
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: "160vmax",
                height: "160vmax",
                marginLeft: "-80vmax",
                marginTop: "-80vmax",
                background: ringGradient,
                animation: "miSpinGlow 10s linear infinite",
              }}
            />
          </div>

          {/* Layer 3: Razor-sharp glowing neon rim */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              padding: 3,
              overflow: "hidden",
              borderRadius: 18,
              WebkitMask:
                "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
              opacity: Math.min(1, 0.95 * b),
            }}
          >
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                width: "160vmax",
                height: "160vmax",
                marginLeft: "-80vmax",
                marginTop: "-80vmax",
                background: ringGradient,
                animation: "miSpinGlow 10s linear infinite",
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};

createRoot(document.getElementById("root")!).render(<GlowOverlay />);
