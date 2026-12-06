import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import {
  getDatabase,
  ref,
  set,
  update,
  onValue,
  off,
  onDisconnect,
  type Database,
  type Unsubscribe,
} from "firebase/database";
import { RemoteCommandSchema, type MediaSession, type RemoteCommand, type SystemStatus, type AudioDevice, type GlowConfig, type PinnedApp, type ModuleId } from "../shared/protocol";
import type { AppLogger } from "./logger";
import { encryptStateEnvelope, type SecurityManager } from "./security";
import type { FirebasePublicConfig } from "./settings";

export interface SyncStatePayload {
  activeMedia: MediaSession | null;
  sessions: Array<{
    sessionId: string;
    appName: string;
    title: string;
    artist: string;
    playing: boolean;
    sourceIcon?: string;
  }>;
  system: SystemStatus;
  audioDevices: AudioDevice[];
  accentColor: string;
  currentSticker: string;
  idleStyle?: string;
  glow: GlowConfig;
  activeModule: ModuleId;
  pinnedApps: Array<Pick<PinnedApp, "id" | "name" | "icon" | "bg">>;
  timersSummary?: unknown;
  recentNotes?: Array<{ id: string; title: string; updatedAt: number; preview: string }>;
  recentClipboard?: Array<{ id: string; kind: string; preview: string; createdAt: number }>;
  dropOffers?: unknown[];
  lanUrl?: string;
  desktopVersion: string;
}

export interface FirebaseSyncCallbacks {
  onCommand: (cmd: RemoteCommand) => void;
  onStatusChange: (status: string, message: string) => void;
}

export class FirebaseSyncService {
  private appInstance: FirebaseApp | null = null;
  private db: Database | null = null;
  private currentRoom = "";
  private unsubCmd: Unsubscribe | null = null;
  private unsubClientPresence: Unsubscribe | null = null;
  private lastCmdId: string | null = null;
  private initialCmdSnapshot = true;
  private lastPushedJson = "";
  private lastPushAt = 0;
  private pendingPushState: SyncStatePayload | null = null;
  private pushThrottleTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly security: SecurityManager,
    private readonly logger: AppLogger,
    private readonly callbacks: FirebaseSyncCallbacks
  ) {}

  async connect(config: FirebasePublicConfig, roomCode: string): Promise<boolean> {
    await this.cleanup();
    if (!config.projectId && !config.databaseURL) {
      this.callbacks.onStatusChange("not_configured", "Firebase not configured");
      return false;
    }
    const cleanRoom = roomCode.trim();
    if (!cleanRoom) {
      this.callbacks.onStatusChange("not_configured", "Room code missing");
      return false;
    }

    const databaseURL =
      config.databaseURL || `https://${config.projectId}-default-rtdb.firebaseio.com`;

    try {
      this.currentRoom = cleanRoom;
      this.appInstance = initializeApp(
        {
          ...config,
          databaseURL,
        },
        `media-island-${Date.now()}`
      );
      this.db = getDatabase(this.appInstance);
      this.initialCmdSnapshot = true;
      this.lastCmdId = null;

      const desktopStatusRef = ref(this.db, `rooms/${cleanRoom}/desktopOnline`);
      set(desktopStatusRef, true).catch(() => {});
      onDisconnect(desktopStatusRef)
        .set(false)
        .catch(() => {});

      const cmdRef = ref(this.db, `rooms/${cleanRoom}/command`);
      this.unsubCmd = onValue(
        cmdRef,
        (snap) => {
          const val = snap.val();
          if (this.initialCmdSnapshot) {
            this.initialCmdSnapshot = false;
            if (val && typeof val.id === "string") {
              this.lastCmdId = val.id;
            }
            return;
          }
          if (!val || typeof val !== "object") return;
          if (typeof val.id === "string" && val.id === this.lastCmdId) return;
          if (typeof val.ts === "number" && Date.now() - val.ts > 20_000) return;

          const parsed = RemoteCommandSchema.safeParse(val);
          if (!parsed.success) {
            this.logger.warn("firebase", "Rejected malformed remote command", {
              issues: parsed.error.issues.length,
            });
            return;
          }
          const cmd = parsed.data;
          if (!this.security.checkRateLimit(cmd.deviceId || "firebase")) {
            this.logger.warn("firebase", "Rate limited command", { cmd: cmd.cmd });
            return;
          }
          const verify = this.security.verifySignedCommand(cmd, cleanRoom);
          if (!verify.ok) {
            this.logger.warn("firebase", "Blocked invalid/unauthenticated remote command", {
              reason: verify.reason,
              deviceId: cmd.deviceId,
            });
            return;
          }

          if (typeof val.id === "string") this.lastCmdId = val.id;
          this.callbacks.onCommand(cmd);
        },
        (err) => {
          this.callbacks.onStatusChange("error", err.message);
        }
      );

      const presenceRef = ref(this.db, `rooms/${cleanRoom}/activeClient`);
      this.unsubClientPresence = onValue(presenceRef, (snap) => {
        const val = snap.val() as { deviceId?: string; label?: string; ts?: number } | null;
        if (val?.deviceId) {
          this.security.touchActive(val.deviceId, val.label || "Mobile");
        } else {
          this.security.releaseActive();
        }
      });

      this.heartbeatTimer = setInterval(() => {
        if (!this.db || !this.currentRoom) return;
        update(ref(this.db, `rooms/${this.currentRoom}`), {
          desktopOnline: true,
          heartbeatTs: Date.now(),
        }).catch(() => {});
      }, 25_000);

      this.callbacks.onStatusChange("connected", `Room ${cleanRoom.slice(0, 8)}...`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.callbacks.onStatusChange("error", msg);
      return false;
    }
  }

  pushState(state: SyncStatePayload, immediate = false): void {
    if (!this.db || !this.currentRoom) return;
    const serialized = JSON.stringify(state);
    if (serialized === this.lastPushedJson) return;

    const flush = (payload: SyncStatePayload, jsonStr: string) => {
      if (!this.db || !this.currentRoom) return;
      this.lastPushedJson = jsonStr;
      this.lastPushAt = Date.now();
      const encrypted = encryptStateEnvelope(
        this.security.getPairingSecret(),
        payload as unknown as Record<string, unknown>
      );
      update(ref(this.db, `rooms/${this.currentRoom}`), {
        state: encrypted,
        desktopOnline: true,
      }).catch(() => {});
    };

    const elapsed = Date.now() - this.lastPushAt;
    if (immediate || elapsed >= 1500) {
      if (this.pushThrottleTimer) {
        clearTimeout(this.pushThrottleTimer);
        this.pushThrottleTimer = null;
      }
      this.pendingPushState = null;
      flush(state, serialized);
      return;
    }

    this.pendingPushState = state;
    if (!this.pushThrottleTimer) {
      const waitMs = Math.max(120, 1500 - elapsed);
      this.pushThrottleTimer = setTimeout(() => {
        this.pushThrottleTimer = null;
        const latest = this.pendingPushState;
        this.pendingPushState = null;
        if (latest) {
          const latestJson = JSON.stringify(latest);
          if (latestJson !== this.lastPushedJson) {
            flush(latest, latestJson);
          }
        }
      }, waitMs);
    }
  }

  async cleanup(): Promise<void> {
    if (this.pushThrottleTimer) {
      clearTimeout(this.pushThrottleTimer);
      this.pushThrottleTimer = null;
    }
    this.pendingPushState = null;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubCmd) {
      this.unsubCmd();
      this.unsubCmd = null;
    }
    if (this.unsubClientPresence) {
      this.unsubClientPresence();
      this.unsubClientPresence = null;
    }
    if (this.db && this.currentRoom) {
      try {
        off(ref(this.db, `rooms/${this.currentRoom}/command`));
        await set(ref(this.db, `rooms/${this.currentRoom}/desktopOnline`), false);
      } catch {
        // ignore
      }
    }
    if (this.appInstance) {
      try {
        await deleteApp(this.appInstance);
      } catch {
        // ignore
      }
    }
    this.appInstance = null;
    this.db = null;
    this.lastPushedJson = "";
  }
}
