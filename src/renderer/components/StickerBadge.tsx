import React, { useEffect, useState } from "react";
import type { StickerEntry } from "../types";

let catalogPromise: Promise<StickerEntry[]> | null = null;

export function getStickersList(): Promise<StickerEntry[]> {
  if (!catalogPromise) {
    catalogPromise = window.island
      .loadStickersCatalog()
      .then((res) => (Array.isArray(res) ? res : res?.stickers ?? []))
      .catch(() => []);
  }
  return catalogPromise;
}

export const StickerBadge: React.FC<{
  stickerId: string;
  size?: number;
  spinning?: boolean;
}> = ({ stickerId, size = 24, spinning = false }) => {
  const [svg, setSvg] = useState<string>("");

  useEffect(() => {
    let alive = true;
    getStickersList().then((list) => {
      if (!alive || !list.length) return;
      const found = list.find((s) => s.id === stickerId) ?? list[0];
      if (found) setSvg(found.svg);
    });
    return () => {
      alive = false;
    };
  }, [stickerId]);

  if (!svg) return null;

  return (
    <span
      className={spinning ? "vinyl-spin" : ""}
      style={{
        width: size,
        height: size,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};
