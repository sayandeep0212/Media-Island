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
import type { SecurityManager } from "./security";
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
          const verify = this.security.verifyDevice(
            cmd.deviceId || "firebase-anon",
            cmd.token,
            cleanRoom
          );
          if (!verify.ok && verify.reason === "device_revoked") {
            this.logger.warn("firebase", "Blocked revoked device", { deviceId: cmd.deviceId });
            return;
          }
          if (verify.reason === "room_busy") {
            this.logger.warn("firebase", "Blocked competing device while room locked", {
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

  pushState(state: SyncStatePayload): void {
    if (!this.db || !this.currentRoom) return;
    // Strip overly large sourceIcons inside list if total payload would bloat RTDB
    const serialized = JSON.stringify(state);
    if (serialized === this.lastPushedJson) return;
    this.lastPushedJson = serialized;

    update(ref(this.db, `rooms/${this.currentRoom}`), {
      state: {
        ...state,
        ts: Date.now(),
      },
      desktopOnline: true,
    }).catch(() => {});
  }

  async cleanup(): Promise<void> {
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
