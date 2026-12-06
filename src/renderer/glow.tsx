import React, { useEffect, useRef, useState } from "react";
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

  const auraRef = useRef<HTMLDivElement | null>(null);
  const bloomRef = useRef<HTMLDivElement | null>(null);
  const beatRef = useRef({
    latestBands: new Array(48).fill(0),
    smoothedBass: 0,
    runningAvgBass: 0,
    smoothedMid: 0,
    lastAudioAt: 0,
  });
  const stateRef = useRef({
    enabled: false,
    sleepBlackout: false,
    brightness: 100,
    isPlaying: false,
    primaryHex: "#00f0ff",
    secondaryHex: "#b537f2",
  });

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
    const off5 = window.island.on("media:fft", (bands: number[]) => {
      if (Array.isArray(bands) && bands.length > 0) {
        beatRef.current.latestBands = bands;
        beatRef.current.lastAudioAt = performance.now();
      }
    });
    return () => {
      off1();
      off2();
      off3();
      off4();
      off5();
    };
  }, []);

  const mode = glow.mode || "aurora";
  const baseColor =
    mode === "accent"
      ? accent
      : mode === "custom"
      ? glow.customColor || "#00f0ff"
      : PRESET_COLORS[mode] || "#00f0ff";

  const edgeColors =
    mode === "aurora"
      ? {
          top: "#00f0ff",
          right: "#3b82f6",
          left: "#b537f2",
          bottom: "#ff6b35",
        }
      : {
          top: baseColor,
          right: shadeHex(baseColor, 0.25),
          left: baseColor,
          bottom: shadeHex(baseColor, -0.15),
        };

  stateRef.current = {
    enabled: Boolean(glow.enabled),
    sleepBlackout: Boolean(glow.sleepBlackout),
    brightness: glow.brightness ?? 100,
    isPlaying,
    primaryHex: edgeColors.top,
    secondaryHex: edgeColors.left,
  };

  // Real-time 60fps sound-beat envelope driving soft neon aura (no hard box outline)
  useEffect(() => {
    let rafId = 0;
    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      const aura = auraRef.current;
      const bloom = bloomRef.current;
      if (!aura || !bloom) return;

      const st = stateRef.current;
      if (!st.enabled || st.sleepBlackout) return;

      const b = Math.max(0.1, Math.min(1.5, st.brightness / 100));
      const br = beatRef.current;
      const hasRecentFft = st.isPlaying && now - br.lastAudioAt < 400;

      let bassSum = 0;
      let midSum = 0;
      if (hasRecentFft) {
        const bands = br.latestBands;
        for (let i = 0; i < 8; i++) bassSum += bands[i] || 0;
        for (let i = 8; i < 24; i++) midSum += bands[i] || 0;
      }
      const rawBass = hasRecentFft ? Math.min(1, (bassSum / 8) * 1.65) : 0;
      const rawMid = hasRecentFft ? Math.min(1, (midSum / 16) * 1.45) : 0;

      // Fast attack on kick drum, silky exponential release
      const bassRate = rawBass > br.smoothedBass ? 0.52 : 0.14;
      const midRate = rawMid > br.smoothedMid ? 0.42 : 0.16;
      br.smoothedBass += (rawBass - br.smoothedBass) * bassRate;
      br.smoothedMid += (rawMid - br.smoothedMid) * midRate;
      br.runningAvgBass += (rawBass - br.runningAvgBass) * 0.04;

      const beatPunch = Math.max(0, br.smoothedBass - br.runningAvgBass * 0.72);
      const idleWave = 0.5 + 0.5 * Math.sin(now * 0.0018);

      // Energy 0..1 driven by live beats when audio plays, gentle soft breath when idle
      const energy = st.isPlaying
        ? Math.min(1, br.smoothedBass * 0.65 + br.smoothedMid * 0.25 + beatPunch * 0.85 + 0.14)
        : 0.18 + idleWave * 0.14;

      const targetOpacity = Math.max(0.08, Math.min(1, (0.34 + energy * 0.66) * Math.min(1.15, b)));
      const glowScale = 0.96 + energy * (0.06 * Math.min(1.25, b));
      const sat = (1.15 + energy * 0.55).toFixed(2);
      const bright = (0.88 + energy * 0.42).toFixed(2);

      aura.style.opacity = targetOpacity.toFixed(3);
      aura.style.filter = `saturate(${sat}) brightness(${bright})`;
      bloom.style.transform = `scale(${glowScale.toFixed(4)}) translateZ(0)`;
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  if (locked) return null;

  const b = Math.max(0.1, Math.min(1.5, (glow.brightness ?? 100) / 100));
  const softDepth = Math.round(92 + b * 44);
  const spreadPx = Math.round(68 + b * 36);

  const softFade = (dir: string, color: string) =>
    `linear-gradient(${dir}, ${hexToRgba(color, 0.78 * b)} 0%, ${hexToRgba(
      color,
      0.34 * b
    )} 34%, ${hexToRgba(color, 0.09 * b)} 70%, transparent 100%)`;

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative", pointerEvents: "none", overflow: "hidden" }}>
      <style>{`
        @keyframes miAuroraDrift {
          0% { transform: rotate(0deg) scale(1.06); }
          50% { transform: rotate(180deg) scale(1.14); }
          100% { transform: rotate(360deg) scale(1.06); }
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
          ref={auraRef}
          style={{
            position: "fixed",
            inset: 0,
            pointerEvents: "none",
            opacity: Math.min(1, 0.55 * b),
            transition: "opacity 120ms linear",
            willChange: "opacity, filter",
          }}
        >
          {/* Soft inward perimeter shadow — NO hard edge line */}
          <div
            style={{
              position: "fixed",
              inset: -8,
              pointerEvents: "none",
              boxShadow: `inset 0 0 ${spreadPx}px ${hexToRgba(
                edgeColors.top,
                0.7 * b
              )}, inset 0 0 ${Math.round(spreadPx * 1.9)}px ${hexToRgba(
                edgeColors.left,
                0.45 * b
              )}`,
            }}
          />

          {/* Heavily blurred diffused aurora / perimeter edge blooms that scale softly on each beat */}
          <div
            ref={bloomRef}
            style={{
              position: "fixed",
              inset: -24,
              pointerEvents: "none",
              filter: `blur(${Math.round(32 + b * 12)}px)`,
              transformOrigin: "center center",
              willChange: "transform",
            }}
          >
            {/* Top diffused neon cloud */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: softDepth,
                background: softFade("to bottom", edgeColors.top),
              }}
            />
            {/* Bottom diffused neon cloud */}
            <div
              style={{
                position: "absolute",
                bottom: 0,
                left: 0,
                right: 0,
                height: softDepth,
                background: softFade("to top", edgeColors.bottom),
              }}
            />
            {/* Left diffused neon cloud */}
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: softDepth,
                background: softFade("to right", edgeColors.left),
              }}
            />
            {/* Right diffused neon cloud */}
            <div
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                right: 0,
                width: softDepth,
                background: softFade("to left", edgeColors.right),
              }}
            />

            {/* Corner radial light clouds so corners blend organically without a box silhouette */}
            {mode === "aurora" && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  opacity: 0.42 * b,
                  background: `
                    radial-gradient(circle at 8% 8%, ${hexToRgba("#b537f2", 0.75)} 0%, transparent 38%),
                    radial-gradient(circle at 92% 10%, ${hexToRgba("#00f0ff", 0.75)} 0%, transparent 40%),
                    radial-gradient(circle at 10% 92%, ${hexToRgba("#ff2a6d", 0.7)} 0%, transparent 38%),
                    radial-gradient(circle at 92% 90%, ${hexToRgba("#ff8a3d", 0.75)} 0%, transparent 40%)
                  `,
                  animation: "miAuroraDrift 18s ease-in-out infinite",
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

createRoot(document.getElementById("root")!).render(<GlowOverlay />);
