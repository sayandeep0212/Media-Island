import { EventEmitter } from "events";
import {
  interpolatePlaybackPosition,
  rankMediaSessions,
} from "../../shared/media-ranking";
import type { MediaSession } from "../../shared/protocol";
import type { SettingsStore } from "../settings";
import type { SidecarSupervisor } from "../sidecar";

export interface MediaSnapshot {
  active: MediaSession | null;
  sessions: MediaSession[];
  pinnedSessionId: string | null;
  hasAnySource: boolean;
  fftActive: boolean;
}

export class MediaCoordinator extends EventEmitter {
  private gsmtcSessions: MediaSession[] = [];
  private extensionSession: MediaSession | null = null;
  private extensionUpdatedAt = 0;
  private pinnedSessionId: string | null = null;
  private recentActivityMap: Record<string, number> = {};
  private lastSnapshot: MediaSnapshot = {
    active: null,
    sessions: [],
    pinnedSessionId: null,
    hasAnySource: false,
    fftActive: false,
  };

  private islandVisible = true;
  private islandExpanded = false;
  private fftTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly sidecar: SidecarSupervisor,
    private readonly settingsStore: SettingsStore
  ) {
    super();

    this.sidecar.on("media_sessions", (sessions: MediaSession[]) => {
      this.handleGsmtcSessions(sessions);
    });

    this.sidecar.on("ready", () => {
      this.sidecar
        .getSessions()
        .then((s) => this.handleGsmtcSessions(s))
        .catch(() => {});
    });

    this.sidecar.on("fft", (bands: number[]) => {
      this.emit("fft", bands);
    });
  }

  setIslandSurfaceState(visible: boolean, expanded: boolean): void {
    this.islandVisible = visible;
    this.islandExpanded = expanded;
    this.syncFftState();
  }

  selectSource(sessionId: string | null): MediaSnapshot {
    this.pinnedSessionId = sessionId;
    return this.recomputeAndEmit();
  }

  ingestExtensionState(payload: {
    playing?: boolean;
    title?: string;
    artist?: string;
    art?: string;
    duration?: number;
    position?: number;
    source?: string;
  }): void {
    const settings = this.settingsStore.get();
    if (!settings.enhancedExtensionMode) {
      // Extension telemetry ignored unless user opts into enhanced mode
      return;
    }
    const title = (payload.title || "").trim();
    if (!title) {
      this.extensionSession = null;
      this.recomputeAndEmit();
      return;
    }

    const now = Date.now();
    this.extensionUpdatedAt = now;
    const source = (payload.source || "Browser").trim();
    this.extensionSession = {
      sessionId: `ext:${source.toLowerCase()}`,
      appId: `extension.${source.toLowerCase()}`,
      appName: `${source} (Ext)`,
      title,
      artist: (payload.artist || source).trim(),
      album: "",
      status: payload.playing ? "playing" : "paused",
      playing: Boolean(payload.playing),
      playbackType: "music",
      positionSec: Math.max(0, Number(payload.position || 0)),
      durationSec: Math.max(0, Number(payload.duration || 0)),
      startSec: 0,
      endSec: Math.max(0, Number(payload.duration || 0)),
      isLive: Number(payload.duration || 0) <= 0,
      lastUpdatedMs: now,
      artHash: "",
      artDataUrl: typeof payload.art === "string" ? payload.art : "",
      sourceIcon: "",
      isAd: false,
      viaExtension: true,
      shuffleActive: null,
      repeatMode: "none",
      controls: {
        play: true,
        pause: true,
        next: true,
        prev: true,
        seek: true,
        shuffle: false,
        repeat: false,
      },
    };
    this.recomputeAndEmit();
  }

  private handleGsmtcSessions(sessions: MediaSession[]): void {
    const now = Date.now();
    for (const s of sessions) {
      if (s.playing) {
        this.recentActivityMap[s.sessionId] = now;
      } else if (!this.recentActivityMap[s.sessionId]) {
        this.recentActivityMap[s.sessionId] = s.lastUpdatedMs || now;
      }
    }

    // Clear stale pinned session if tab/app closed
    if (
      this.pinnedSessionId &&
      this.pinnedSessionId !== "ext:browser" &&
      !sessions.some((s) => s.sessionId === this.pinnedSessionId)
    ) {
      this.pinnedSessionId = null;
    }

    this.gsmtcSessions = sessions;
    this.recomputeAndEmit();
  }

  recomputeAndEmit(): MediaSnapshot {
    const settings = this.settingsStore.get();
    const combined: MediaSession[] = [...this.gsmtcSessions];

    if (
      settings.enhancedExtensionMode &&
      this.extensionSession &&
      Date.now() - this.extensionUpdatedAt < 120_000
    ) {
      // Only expose optional extension session if GSMTC didn't already give richer same title
      const dup = combined.some(
        (s) => s.title.toLowerCase() === this.extensionSession!.title.toLowerCase()
      );
      if (!dup) {
        combined.push(this.extensionSession);
      }
    }

    const { ordered, active } = rankMediaSessions(combined, {
      pinnedSessionId: this.pinnedSessionId,
      priorityApps: settings.priorityMediaApps,
      ignoredApps: settings.ignoredMediaApps,
      recentActivityMap: this.recentActivityMap,
    });

    const fftShouldRun = this.computeFftShouldRun(active);

    const snapshot: MediaSnapshot = {
      active,
      sessions: ordered,
      pinnedSessionId: this.pinnedSessionId,
      hasAnySource: ordered.length > 0,
      fftActive: fftShouldRun,
    };
    this.lastSnapshot = snapshot;
    this.syncFftState();
    this.emit("snapshot", snapshot);
    return snapshot;
  }

  private computeFftShouldRun(active: MediaSession | null): boolean {
    if (!active?.playing) return false;
    const g = this.settingsStore.get().glow;
    const glowActive = Boolean(g.enabled && !g.sleepBlackout);
    return Boolean((this.islandVisible && this.islandExpanded) || glowActive);
  }

  private syncFftState(): void {
    const shouldRun = this.computeFftShouldRun(this.lastSnapshot.active);
    if (this.fftTimer) {
      clearTimeout(this.fftTimer);
      this.fftTimer = null;
    }
    if (shouldRun) {
      this.sidecar.setFftEnabled(true);
    } else {
      // Short debounce before stopping loopback capture to avoid flip-flopping on hover jitter
      this.fftTimer = setTimeout(() => {
        this.sidecar.setFftEnabled(false);
      }, 250);
    }
  }

  getSnapshot(): MediaSnapshot {
    if (!this.lastSnapshot.active) return this.lastSnapshot;
    const interpolatedActive: MediaSession = {
      ...this.lastSnapshot.active,
      positionSec: interpolatePlaybackPosition(this.lastSnapshot.active),
    };
    return {
      ...this.lastSnapshot,
      active: interpolatedActive,
    };
  }

  async dispatchControl(
    cmd: "play" | "pause" | "playpause" | "toggle" | "next" | "prev" | "previous" | "stop" | "seek" | "shuffle" | "repeat",
    sessionId?: string,
    value?: number | boolean | string
  ): Promise<boolean> {
    const targetId = sessionId || this.lastSnapshot.active?.sessionId;
    const normalized = cmd === "toggle" ? "playpause" : cmd === "previous" ? "prev" : cmd;

    if (targetId?.startsWith("ext:")) {
      this.emit("extension_command", { cmd: normalized, value });
      return true;
    }

    const ok = await this.sidecar.sendMediaCommand(normalized, targetId, value);
    // Refresh sessions shortly after a control command so UI catches immediate transition
    setTimeout(() => {
      this.sidecar
        .getSessions()
        .then((s) => this.handleGsmtcSessions(s))
        .catch(() => {});
    }, 160);
    return ok;
  }

  runSourceHealthCheck(): {
    sidecarOk: boolean;
    gsmtcSessionCount: number;
    detectedApps: string[];
    extensionOptional: boolean;
    notes: string[];
  } {
    const health = this.sidecar.getHealth();
    const detectedApps = Array.from(
      new Set(this.gsmtcSessions.map((s) => s.appName))
    );
    const notes: string[] = [];
    if (!health.binaryExists) {
      notes.push("Native Windows GSMTC/WASAPI sidecar binary is missing.");
    } else if (!health.running) {
      notes.push("Native media sidecar is currently restarting.");
    } else if (this.gsmtcSessions.length === 0) {
      notes.push(
        "No active Windows media sessions found right now. Play audio in Spotify, Chrome, Edge, Firefox, VLC, etc., to see them immediately."
      );
    }
    if (this.settingsStore.get().enhancedExtensionMode) {
      notes.push("Optional Chrome Extension Enhanced Mode is enabled.");
    }
    return {
      sidecarOk: health.running,
      gsmtcSessionCount: this.gsmtcSessions.length,
      detectedApps,
      extensionOptional: true,
      notes,
    };
  }
}
