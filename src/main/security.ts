import crypto from "crypto";
import type { PairedDevice, SettingsStore } from "./settings";

const MAX_REQUESTS_PER_WINDOW = 45;
const WINDOW_MS = 10_000;

export function hashPairingToken(secret: string, token: string): string {
  return crypto.createHmac("sha256", secret).update(token).digest("hex");
}

export function issuePairingToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export class SecurityManager {
  private activeClientId: string | null = null;
  private activeClientLabel = "";
  private activeSeenAt = 0;
  private rateCounters = new Map<string, { count: number; windowStart: number }>();

  constructor(private readonly settingsStore: SettingsStore) {}

  pairDevice(deviceId: string, label: string, roomCode: string): { ok: true; token: string } | { ok: false; error: string } {
    const settings = this.settingsStore.get();
    if (!roomCode || roomCode !== settings.roomCode) {
      return { ok: false, error: "Invalid room code" };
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

  verifyDevice(deviceId?: string, token?: string, roomCode?: string): { ok: boolean; reason?: string } {
    const settings = this.settingsStore.get();
    if (roomCode && roomCode !== settings.roomCode) {
      return { ok: false, reason: "room_mismatch" };
    }

    if (!deviceId) {
      return { ok: false, reason: "missing_device_id" };
    }

    const existing = settings.pairedDevices.find((d) => d.deviceId === deviceId);
    if (existing?.revoked) {
      return { ok: false, reason: "device_revoked" };
    }

    if (token && existing) {
      const candidateHash = hashPairingToken(settings.pairingSecret, token);
      const a = Buffer.from(candidateHash, "hex");
      const b = Buffer.from(existing.tokenHash, "hex");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { ok: false, reason: "invalid_token" };
      }
      this.touchActive(deviceId, existing.label);
      return { ok: true };
    }

    // Legacy / QR direct room auth allowed only if room has no token-locked active conflict
    if (roomCode === settings.roomCode && !existing?.revoked) {
      if (
        this.activeClientId &&
        this.activeClientId !== deviceId &&
        Date.now() - this.activeSeenAt < 45_000
      ) {
        return { ok: false, reason: "room_busy" };
      }
      this.touchActive(deviceId, "Mobile Remote");
      return { ok: true };
    }

    return { ok: false, reason: "unauthorized" };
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
