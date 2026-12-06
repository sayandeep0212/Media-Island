import React, { useEffect, useRef } from "react";

interface AudioSpectrumProps {
  playing: boolean;
  bandsCount?: number;
  height?: number;
}

/**
 * GPU-composited audio spectrum visualizer.
 * Subscribes directly to `media:fft` and mutates bar `transform: scaleY(...)`
 * via refs so NotchShell/MediaModule do not re-render 45 times per second.
 */
export const AudioSpectrum: React.FC<AudioSpectrumProps> = ({
  playing,
  bandsCount = 48,
  height = 62,
}) => {
  const barRefs = useRef<Array<HTMLDivElement | null>>([]);
  const latestBandsRef = useRef<number[]>(new Array(bandsCount).fill(0));
  const rafRef = useRef<number | null>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    const paint = () => {
      rafRef.current = null;
      const bands = latestBandsRef.current;
      const isPlaying = playingRef.current;
      for (let i = 0; i < bandsCount; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const amp = isPlaying ? bands[i] ?? 0 : 0;
        const scale = isPlaying ? Math.max(0.08, Math.min(1, amp)) : 0.06;
        const opacity = isPlaying ? 0.52 + amp * 0.48 : 0.35;
        el.style.transform = `scaleY(${scale.toFixed(3)})`;
        el.style.opacity = opacity.toFixed(2);
      }
    };

    paint();
    const unsub = window.island.on("media:fft", (bands: number[]) => {
      if (Array.isArray(bands)) {
        latestBandsRef.current = bands;
        if (rafRef.current === null) {
          rafRef.current = window.requestAnimationFrame(paint);
        }
      }
    });

    return () => {
      unsub();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [bandsCount]);

  useEffect(() => {
    const bands = latestBandsRef.current;
    for (let i = 0; i < bandsCount; i++) {
      const el = barRefs.current[i];
      if (!el) continue;
      const amp = playing ? bands[i] ?? 0 : 0;
      const scale = playing ? Math.max(0.08, Math.min(1, amp)) : 0.06;
      el.style.transform = `scaleY(${scale.toFixed(3)})`;
      el.style.opacity = (playing ? 0.52 + amp * 0.48 : 0.35).toFixed(2);
    }
  }, [playing, bandsCount]);

  return (
    <div
      className="card"
      style={{
        flex: 1,
        display: "flex",
        alignItems: "flex-end",
        gap: 3,
        padding: "10px 12px",
        minHeight: height,
      }}
    >
      {Array.from({ length: bandsCount }, (_, i) => (
        <div
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          style={{
            flex: 1,
            height: "100%",
            transformOrigin: "bottom",
            transform: "scaleY(0.06)",
            background: playing ? "var(--accent)" : "rgba(255,255,255,0.22)",
            borderRadius: 99,
            opacity: 0.35,
            willChange: "transform, opacity",
          }}
        />
      ))}
    </div>
  );
};
