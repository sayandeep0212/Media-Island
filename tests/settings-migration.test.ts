import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { SettingsStore } from "../src/main/settings";

describe("SettingsStore v1.3.1 -> v2.0.0 migration", () => {
  it("preserves legacy user preferences and creates settings.v1.bak.json", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mi-mig-"));
    const legacy = {
      accentColor: "#ff00aa",
      roomCode: "legacy99",
      currentSticker: "rocket",
      timeFormat: "24h",
      customPosition: { x: 420, y: 12 },
      glow: { enabled: true, mode: "pink", brightness: 120 },
    };
    fs.writeFileSync(path.join(dir, "settings.json"), JSON.stringify(legacy), "utf8");

    const store = new SettingsStore(dir, { projectId: "media-island" });
    const upgraded = store.get();

    expect(upgraded.schemaVersion).toBe(2);
    expect(upgraded.accentColor).toBe("#ff00aa");
    expect(upgraded.roomCode).toBe("legacy99");
    expect(upgraded.currentSticker).toBe("rocket");
    expect(upgraded.timeFormat).toBe("24h");
    expect(upgraded.customPosition).toEqual({ x: 420, y: 12 });
    expect(upgraded.glow.enabled).toBe(true);
    expect(upgraded.glow.mode).toBe("pink");
    expect(upgraded.pairingSecret.length).toBeGreaterThanOrEqual(16);
    expect(fs.existsSync(path.join(dir, "settings.v1.bak.json"))).toBe(true);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
