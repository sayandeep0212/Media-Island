import crypto from "crypto";
import type { PairedDevice, SettingsStore } from "./settings";

const MAX_REQUESTS_PER_WINDOW = 45;
const WINDOW_MS = 10_000;
const SIGNATURE_MAX_SKEW_MS = 35_000;

export function hashPairingToken(secret: string, token: string): string {
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

export function issuePairingToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export function stableSerialize(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableSerialize(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(",")}}`;
}

export function signCommandHmac(
  secret: string,
  fields: {
    id: string;
    cmd: string;
    ts: number;
    deviceId: string;
    sessionId?: string;
    value?: unknown;
  }
): string {
  const canonical = `v1|${fields.id}|${fields.cmd}|${fields.ts}|${fields.deviceId}|${
    fields.sessionId || ""
  }|${stableSerialize(fields.value ?? null)}`;
  return crypto.createHmac("sha256", secret).update(canonical).digest("hex");
}

export function signPairHandshake(
  secret: string,
  deviceId: string,
  roomCode: string,
  ts: number
): string {
  const canonical = `pair-v1|${deviceId}|${roomCode}|${ts}`;
  return crypto.createHmac("sha256", secret).update(canonical).digest("hex");
}

export function signHttpAction(
  secret: string,
  method: string,
  pathname: string,
  deviceId: string,
  ts: number
): string {
  const canonical = `http-v1|${method.toUpperCase()}|${pathname}|${deviceId}|${ts}`;
  return crypto.createHmac("sha256", secret).update(canonical).digest("hex");
}

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret, "utf8").digest();
}

export interface EncryptedStateEnvelope {
  e2e: 1;
  iv: string;
  ct: string;
  desktopVersion: string;
  ts: number;
}

export function encryptStateEnvelope(
  secret: string,
  payload: Record<string, unknown>
): EncryptedStateEnvelope {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Web Crypto AES-GCM expects ciphertext || authTag concatenated
  const combined = Buffer.concat([encrypted, tag]);
  return {
    e2e: 1,
    iv: iv.toString("base64"),
    ct: combined.toString("base64"),
    desktopVersion: String(payload.desktopVersion || "2.0.0"),
    ts: Date.now(),
  };
}

export function decryptStateEnvelope(
  secret: string,
  env: { iv: string; ct: string }
): Record<string, unknown> {
  const key = deriveAesKey(secret);
  const iv = Buffer.from(env.iv, "base64");
  const combined = Buffer.from(env.ct, "base64");
  if (combined.length < 16) {
    throw new Error("Invalid ciphertext");
  }
  const tag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(0, combined.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(dec.toString("utf8")) as Record<string, unknown>;
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!/^[0-9a-fA-F]+$/.test(aHex) || !/^[0-9a-fA-F]+$/.test(bHex)) return false;
  const a = Buffer.from(aHex.toLowerCase(), "hex");
  const b = Buffer.from(bHex.toLowerCase(), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class SecurityManager {
  private activeClientId: string | null = null;
  private activeClientLabel = "";
  private activeSeenAt = 0;
  private rateCounters = new Map<string, { count: number; windowStart: number }>();
  private seenCommandIds = new Map<string, number>();

  constructor(private readonly settingsStore: SettingsStore) {}

  getPairingSecret(): string {
    return this.settingsStore.get().pairingSecret;
  }

  private pruneReplayCache(now: number): void {
    if (this.seenCommandIds.size < 200) return;
    for (const [id, seenAt] of this.seenCommandIds.entries()) {
      if (now - seenAt > SIGNATURE_MAX_SKEW_MS * 2) {
        this.seenCommandIds.delete(id);
      }
    }
  }

  private checkReplayAndSkew(id?: string, ts?: number): { ok: boolean; reason?: string } {
    const now = Date.now();
    if (typeof ts !== "number" || Math.abs(now - ts) > SIGNATURE_MAX_SKEW_MS) {
      return { ok: false, reason: "stale_timestamp" };
    }
    if (!id || id.length < 4) {
      return { ok: false, reason: "missing_nonce" };
    }
    if (this.seenCommandIds.has(id)) {
      return { ok: false, reason: "replay_detected" };
    }
    this.pruneReplayCache(now);
    this.seenCommandIds.set(id, now);
    return { ok: true };
  }

  pairDevice(
    deviceId: string,
    label: string,
    roomCode: string,
    ts?: number,
    sig?: string
  ): { ok: true; token: string } | { ok: false; error: string } {
    const settings = this.settingsStore.get();
    if (!deviceId || deviceId.length < 4) {
      return { ok: false, error: "Invalid device ID" };
    }
    if (!roomCode || roomCode !== settings.roomCode) {
      return { ok: false, error: "Invalid room code" };
    }

    // Require cryptographic HMAC proof when ts/sig provided (and when invoked from network)
    if (ts !== undefined || sig !== undefined) {
      if (typeof ts !== "number" || Math.abs(Date.now() - ts) > SIGNATURE_MAX_SKEW_MS) {
        return { ok: false, error: "Expired pairing timestamp" };
      }
      const expected = signPairHandshake(settings.pairingSecret, deviceId, roomCode, ts);
      if (!sig || !timingSafeHexEqual(sig, expected)) {
        return { ok: false, error: "Invalid pairing key signature" };
      }
    }

    // Check active device lock (reject stealing if another client actively polled within 45s)
    if (
      this.activeClientId &&
      this.activeClientId !== deviceId &&
      Date.now() - this.activeSeenAt < 45_000
    ) {
      return {
        ok: false,
        error: `Room already actively controlled by ${this.activeClientLabel || "another device"}`,
      };
    }

    const token = issuePairingToken();
    const tokenHash = hashPairingToken(settings.pairingSecret, token);
    const now = Date.now();

    const filtered = settings.pairedDevices.filter((d) => d.deviceId !== deviceId);
    const nextDevice: PairedDevice = {
      deviceId,
      tokenHash,
      label: label.slice(0, 60) || "Phone",
      pairedAt: now,
      lastSeenAt: now,
      revoked: false,
    };

    this.settingsStore.update({ pairedDevices: [...filtered, nextDevice] });
    this.activeClientId = deviceId;
    this.activeClientLabel = nextDevice.label;
    this.activeSeenAt = now;
    return { ok: true, token };
  }

  verifySignedPair(
    deviceId: string,
    label: string,
    roomCode: string,
    ts?: number,
    sig?: string
  ): { ok: true; token: string } | { ok: false; error: string } {
    if (typeof ts !== "number" || !sig) {
      return { ok: false, error: "Missing cryptographic pairing signature" };
    }
    return this.pairDevice(deviceId, label, roomCode, ts, sig);
  }

  verifyDevice(deviceId?: string, token?: string, roomCode?: string): { ok: boolean; reason?: string } {
    const settings = this.settingsStore.get();
    if (!roomCode || roomCode !== settings.roomCode) {
      return { ok: false, reason: "room_mismatch" };
    }

    if (!deviceId) {
      return { ok: false, reason: "missing_device_id" };
    }

    const existing = settings.pairedDevices.find((d) => d.deviceId === deviceId);
    if (existing?.revoked) {
      return { ok: false, reason: "device_revoked" };
    }

    if (
      this.activeClientId &&
      this.activeClientId !== deviceId &&
      Date.now() - this.activeSeenAt < 45_000
    ) {
      return { ok: false, reason: "room_busy" };
    }

    if (token && existing) {
      const candidateHash = hashPairingToken(settings.pairingSecret, token);
      if (!timingSafeHexEqual(candidateHash, existing.tokenHash)) {
        return { ok: false, reason: "invalid_token" };
      }
      this.touchActive(deviceId, existing.label);
      return { ok: true };
    }

    if (roomCode === settings.roomCode && !existing?.revoked) {
      this.touchActive(deviceId, "Mobile Remote");
      return { ok: true };
    }

    return { ok: false, reason: "unauthorized" };
  }

  verifySignedCommand(
    cmd: {
      id?: string;
      cmd: string;
      ts?: number;
      deviceId?: string;
      token?: string;
      sig?: string;
      sessionId?: string;
      value?: unknown;
    },
    roomCode: string
  ): { ok: boolean; reason?: string } {
    const baseAuth = this.verifyDevice(cmd.deviceId, cmd.token, roomCode);
    if (!baseAuth.ok) return baseAuth;

    const replayCheck = this.checkReplayAndSkew(cmd.id, cmd.ts);
    if (!replayCheck.ok) return replayCheck;

    const settings = this.settingsStore.get();
    if (!cmd.sig || !cmd.deviceId || !cmd.id || typeof cmd.ts !== "number") {
      return { ok: false, reason: "missing_signature" };
    }
    const expectedSig = signCommandHmac(settings.pairingSecret, {
      id: cmd.id,
      cmd: cmd.cmd,
      ts: cmd.ts,
      deviceId: cmd.deviceId,
      sessionId: cmd.sessionId,
      value: cmd.value,
    });
    if (!timingSafeHexEqual(cmd.sig, expectedSig)) {
      return { ok: false, reason: "invalid_signature" };
    }
    return { ok: true };
  }

  verifySignedHttpRequest(
    method: string,
    pathname: string,
    roomCode: string,
    deviceId: string,
    token: string,
    ts: number,
    sig: string
  ): { ok: boolean; reason?: string } {
    const baseAuth = this.verifyDevice(deviceId, token, roomCode);
    if (!baseAuth.ok) return baseAuth;

    if (!ts || Math.abs(Date.now() - ts) > SIGNATURE_MAX_SKEW_MS) {
      return { ok: false, reason: "stale_timestamp" };
    }
    if (!sig) {
      return { ok: false, reason: "missing_signature" };
    }
    const expected = signHttpAction(this.settingsStore.get().pairingSecret, method, pathname, deviceId, ts);
    if (!timingSafeHexEqual(sig, expected)) {
      return { ok: false, reason: "invalid_signature" };
    }
    return { ok: true };
  }

  touchActive(deviceId: string, label?: string): void {
    this.activeClientId = deviceId;
    if (label) this.activeClientLabel = label;
    this.activeSeenAt = Date.now();
  }

  releaseActive(deviceId?: string): void {
    if (!deviceId || this.activeClientId === deviceId) {
      this.activeClientId = null;
      this.activeClientLabel = "";
      this.activeSeenAt = 0;
    }
  }

  revokeDevice(deviceId: string): void {
    const settings = this.settingsStore.get();
    const updated = settings.pairedDevices.map((d) =>
      d.deviceId === deviceId ? { ...d, revoked: true } : d
    );
    this.settingsStore.update({ pairedDevices: updated });
    this.releaseActive(deviceId);
  }

  checkRateLimit(key: string): boolean {
    const now = Date.now();
    const entry = this.rateCounters.get(key);
    if (!entry || now - entry.windowStart > WINDOW_MS) {
      this.rateCounters.set(key, { count: 1, windowStart: now });
      return true;
    }
    entry.count += 1;
    return entry.count <= MAX_REQUESTS_PER_WINDOW;
  }

  getActiveInfo(): { deviceId: string | null; label: string; lastSeenAt: number } {
    const isStale = Date.now() - this.activeSeenAt > 45_000;
    return {
      deviceId: isStale ? null : this.activeClientId,
      label: isStale ? "" : this.activeClientLabel,
      lastSeenAt: isStale ? 0 : this.activeSeenAt,
    };
  }
}
