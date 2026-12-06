import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { RemoteCommandSchema } from "../src/shared/protocol";
import {
  SecurityManager,
  decryptStateEnvelope,
  encryptStateEnvelope,
  signCommandHmac,
  signHttpAction,
  signPairHandshake,
} from "../src/main/security";
import { SettingsStore } from "../src/main/settings";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mi-sec-test-"));
}

describe("RemoteCommandSchema", () => {
  it("accepts valid transport and module commands including HMAC signature metadata", () => {
    expect(
      RemoteCommandSchema.safeParse({
        cmd: "playpause",
        sessionId: "spotify.exe",
        sig: "a".repeat(64),
        room: "room123",
      }).success
    ).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "seek", value: 42.5 }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "setAccentColor", value: "#22d3ee" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "switchModule", value: "ai-usage" }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "setGlow", value: { mode: "aurora", brightness: 15 } }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "setGlowBrightness", value: 145 }).success).toBe(true);
    expect(RemoteCommandSchema.safeParse({ cmd: "setIdleStyle", value: "sticker" }).success).toBe(true);
  });

  it("rejects out-of-range or malformed payloads", () => {
    expect(RemoteCommandSchema.safeParse({ cmd: "seek", value: -5 }).success).toBe(false);
    expect(RemoteCommandSchema.safeParse({ cmd: "setAccentColor", value: "red" }).success).toBe(false);
    expect(RemoteCommandSchema.safeParse({ cmd: "setVolume", value: 500 }).success).toBe(false);
    expect(RemoteCommandSchema.safeParse({ cmd: "unknownCmd" }).success).toBe(false);
  });
});

describe("SecurityManager & E2EE MITM Protection", () => {
  it("pairs a device with room code, blocks competing active device, and allows after revocation", () => {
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

  it("blocks MITM command tampering, unsigned requests, replay attacks, and wrong-key decryption", () => {
    const dir = makeTempDir();
    const store = new SettingsStore(dir, { projectId: "media-island" });
    const sec = new SecurityManager(store);
    const { roomCode, pairingSecret } = store.get();

    const ts = Date.now();
    const pairSig = signPairHandshake(pairingSecret, "phone-sec", roomCode, ts);
    expect(sec.verifySignedPair("phone-sec", "Phone", roomCode, ts, "bad_sig").ok).toBe(false);

    const paired = sec.verifySignedPair("phone-sec", "Phone", roomCode, ts, pairSig);
    expect(paired.ok).toBe(true);
    if (!paired.ok) throw new Error("expected paired");

    // Valid signed command passes
    const cmdId = "cmd_unique_1";
    const sig = signCommandHmac(pairingSecret, {
      id: cmdId,
      cmd: "setVolume",
      ts,
      deviceId: "phone-sec",
      value: 40,
    });
    expect(
      sec.verifySignedCommand(
        { id: cmdId, cmd: "setVolume", ts, deviceId: "phone-sec", token: paired.token, value: 40, sig },
        roomCode
      ).ok
    ).toBe(true);

    // Replay of identical command id is rejected
    expect(
      sec.verifySignedCommand(
        { id: cmdId, cmd: "setVolume", ts, deviceId: "phone-sec", token: paired.token, value: 40, sig },
        roomCode
      )
    ).toEqual({ ok: false, reason: "replay_detected" });

    // Tampered payload in transit is rejected
    expect(
      sec.verifySignedCommand(
        {
          id: "cmd_unique_2",
          cmd: "shutdownPc",
          ts,
          deviceId: "phone-sec",
          token: paired.token,
          value: 40,
          sig,
        },
        roomCode
      )
    ).toEqual({ ok: false, reason: "invalid_signature" });

    // Unsigned command is rejected
    expect(
      sec.verifySignedCommand(
        { id: "cmd_unique_3", cmd: "playpause", ts, deviceId: "phone-sec", token: paired.token },
        roomCode
      )
    ).toEqual({ ok: false, reason: "missing_signature" });

    // Stale timestamp outside window is rejected
    const staleTs = ts - 120_000;
    const staleSig = signCommandHmac(pairingSecret, {
      id: "cmd_stale",
      cmd: "playpause",
      ts: staleTs,
      deviceId: "phone-sec",
    });
    expect(
      sec.verifySignedCommand(
        { id: "cmd_stale", cmd: "playpause", ts: staleTs, deviceId: "phone-sec", token: paired.token, sig: staleSig },
        roomCode
      )
    ).toEqual({ ok: false, reason: "stale_timestamp" });

    // HTTP signature verification
    const httpSig = signHttpAction(pairingSecret, "GET", "/api/screenshot/latest", "phone-sec", ts);
    expect(
      sec.verifySignedHttpRequest("GET", "/api/screenshot/latest", roomCode, "phone-sec", paired.token, ts, httpSig).ok
    ).toBe(true);
    expect(
      sec.verifySignedHttpRequest("GET", "/api/screenshot/latest", roomCode, "phone-sec", paired.token, ts, "tampered").ok
    ).toBe(false);

    // AES-256-GCM state encryption & tamper/wrong-key rejection
    const env = encryptStateEnvelope(pairingSecret, {
      desktopVersion: "2.0.0",
      recentClipboard: [{ id: "1", text: "secret" }],
    });
    const decrypted = decryptStateEnvelope(pairingSecret, env);
    expect(decrypted.desktopVersion).toBe("2.0.0");
    expect(() => decryptStateEnvelope("wrong_secret", env)).toThrow();

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
