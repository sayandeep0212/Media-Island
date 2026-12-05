import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { GlowConfig } from "./types";
import "./styles.css";

const MODE_GRADIENTS: Record<string, string> = {
  aurora: "conic-gradient(from 0deg, #00f0ff, #7c3aed, #ec4899, #22c55e, #00f0ff)",
  cyan: "linear-gradient(135deg, #06b6d4, #3b82f6, #06b6d4)",
  pink: "linear-gradient(135deg, #ec4899, #f43f5e, #a855f7)",
  sunset: "linear-gradient(135deg, #f97316, #ef4444, #eab308)",
  emerald: "linear-gradient(135deg, #10b981, #14b8a6, #22c55e)",
  purple: "linear-gradient(135deg, #8b5cf6, #6366f1, #ec4899)",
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

  useEffect(() => {
    window.island.getSettings().then((s) => {
      if (s?.glow) setGlow(s.glow);
      if (s?.accentColor) setAccent(s.accentColor);
    });
    const off1 = window.island.on("glow:changed", (next: GlowConfig) => setGlow(next));
    const off2 = window.island.on("settings:changed", (s: any) => {
      if (s?.glow) setGlow(s.glow);
      if (s?.accentColor) setAccent(s.accentColor);
    });
    const off3 = window.island.on("screen-locked", (isLocked: boolean) => setLocked(isLocked));
    return () => {
      off1();
      off2();
      off3();
    };
  }, []);

  if (locked) return null;

  const opacity = Math.min(1, Math.max(0.15, (glow.brightness || 100) / 110));
  const bg =
    glow.mode === "accent"
      ? `linear-gradient(135deg, ${accent}, #06b6d4, ${accent})`
      : glow.mode === "custom"
      ? `linear-gradient(135deg, ${glow.customColor}, ${glow.customColor})`
      : MODE_GRADIENTS[glow.mode] || MODE_GRADIENTS.aurora;

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative", pointerEvents: "none" }}>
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
        <>
          <div
            style={{
              position: "fixed",
              inset: 0,
              padding: "6px",
              opacity,
              background: bg,
              WebkitMask:
                "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
              filter: "blur(10px) saturate(1.4)",
            }}
          />
          <div
            style={{
              position: "fixed",
              inset: 0,
              padding: "2px",
              opacity: Math.min(1, opacity * 0.9),
              background: bg,
              WebkitMask:
                "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
            }}
          />
        </>
      )}
    </div>
  );
};

createRoot(document.getElementById("root")!).render(<GlowOverlay />);
