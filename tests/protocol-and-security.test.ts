import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { RemoteCommandSchema } from "../src/shared/protocol";
import { SecurityManager } from "../src/main/security";
import { SettingsStore } from "../src/main/settings";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mi-sec-test-"));
}

describe("RemoteCommandSchema", () => {
  it("accepts valid transport and module commands", () => {
    expect(RemoteCommandSchema.safeParse({ cmd: "playpause", sessionId: "spotify.exe" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "seek", value: 42.5 }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "setAccentColor", value: "#22d3ee" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "switchModule", value: "ai-usage" }).success).toBe(true);
  });

  it("rejects out-of-range or malformed payloads", () => {
    expect(RemoteCommandSchema.safeParse({ cmd: "seek", value: -5 }).success).toBe(false);
    expect(RemoteCommandSchema.safeParse({ cmd: "setAccentColor", value: "red" }).success).toBe(false);
    expect(RemoteCommandSchema.safeParse({ cmd: "setVolume", value: 500 }).success).toBe(false);
    expect(RemoteCommandSchema.safeParse({ cmd: "unknownCmd" }).success).toBe(false);
  });
});

describe("SecurityManager", () => {
  it("pairs a device with room code, blocks competing active device, and allows after rotation", () => {
    const dir = makeTempDir();
    const store = new SettingsStore(dir, { projectId: "media-island" });
    const sec = new SecurityManager(store);
    const room = store.get().roomCode;

    const first = sec.pairDevice("phone-1", "Pixel", room);
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("expected ok");

    expect(sec.verifyDevice("phone-1", first.token, room).ok).toBe(true);

    // Competing device blocked while phone-1 active
    const second = sec.pairDevice("phone-2", "iPhone", room);
    expect(second.ok).toBe(false);

    // Revoking phone-1 immediately frees lock and blocks phone-1
    sec.revokeDevice("phone-1");
    expect(sec.verifyDevice("phone-1", first.token, room).ok).toBe(false);

    const third = sec.pairDevice("phone-2", "iPhone", room);
    expect(third.ok).toBe(true);

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
