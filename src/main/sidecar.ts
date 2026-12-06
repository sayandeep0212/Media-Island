import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { EventEmitter } from "events";
import fs from "fs";
import path from "path";
import type { AudioDevice, MediaSession, SystemStatus } from "../shared/protocol";
import type { AppLogger } from "./logger";

export interface SidecarHealth {
  running: boolean;
  pid: number | null;
  restarts: number;
  lastError: string;
  binaryPath: string;
  binaryExists: boolean;
}

export interface ActivityState {
  foregroundApp: string;
  foregroundTitle: string;
  idleMs: number;
  isFullscreen: boolean;
}

export interface DeviceLocation {
  latitude: number;
  longitude: number;
  city: string;
  country: string;
}

export interface ClipboardEventPayload {
  kind: "text" | "link" | "files" | "image";
  text?: string;
  files?: string[];
  imageBase64?: string;
  width?: number;
  height?: number;
}

interface PendingReq {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class SidecarSupervisor extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buffer = "";
  private reqCounter = 0;
  private pending = new Map<string, PendingReq>();
  private restarts = 0;
  private lastError = "";
  private stopping = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private fftWanted = false;
  private clipboardWanted = true;

  constructor(
    private readonly binaryPath: string,
    private readonly logger: AppLogger
  ) {
    super();
  }

  start(): void {
    if (this.proc) return;
    this.stopping = false;
    if (!fs.existsSync(this.binaryPath)) {
      this.lastError = `Sidecar binary missing: ${this.binaryPath}`;
      this.logger.error("sidecar", this.lastError);
      this.emit("health", this.getHealth());
      return;
    }

    try {
      const child = spawn(this.binaryPath, [], {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        cwd: path.dirname(this.binaryPath),
      });
      this.proc = child;
      this.buffer = "";
      this.lastError = "";
      this.logger.info("sidecar", `Started sidecar pid=${child.pid ?? "?"}`);

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => this.handleStdout(chunk));

      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        const msg = chunk.trim();
        if (msg) this.logger.warn("sidecar-stderr", msg);
      });

      child.on("error", (err) => {
        this.lastError = err.message;
        this.logger.error("sidecar", "Process error", { error: err.message });
      });

      child.on("exit", (code, signal) => {
        this.proc = null;
        this.rejectAllPending(new Error(`Sidecar exited code=${code} signal=${signal}`));
        this.emit("health", this.getHealth());
        if (!this.stopping) {
          this.scheduleRestart(code, signal);
        }
      });

      this.emit("health", this.getHealth());
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.logger.error("sidecar", "Spawn failed", { error: this.lastError });
      this.scheduleRestart(-1, null);
    }
  }

  stop(): void {
    this.stopping = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.proc) {
      try {
        this.sendFireAndForget({ type: "shutdown" });
        const p = this.proc;
        setTimeout(() => {
          try {
            if (!p.killed) p.kill();
          } catch {
            // ignore
          }
        }, 400);
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.rejectAllPending(new Error("Sidecar stopped"));
  }

  getHealth(): SidecarHealth {
    return {
      running: Boolean(this.proc && !this.proc.killed),
      pid: this.proc?.pid ?? null,
      restarts: this.restarts,
      lastError: this.lastError,
      binaryPath: this.binaryPath,
      binaryExists: fs.existsSync(this.binaryPath),
    };
  }

  private scheduleRestart(code: number | null, signal: NodeJS.Signals | null): void {
    this.restarts += 1;
    const delayMs = Math.min(10_000, 500 * Math.pow(2, Math.min(this.restarts - 1, 4)));
    this.lastError = `Exited (code=${code}, signal=${signal}); restarting in ${delayMs}ms`;
    this.logger.warn("sidecar", this.lastError);
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopping) this.start();
    }, delayMs);
  }

  private handleStdout(chunk: string): void {
    this.buffer += chunk;
    let idx = this.buffer.indexOf("\n");
    while (idx !== -1) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (line) {
        this.processLine(line);
      }
      idx = this.buffer.indexOf("\n");
    }
  }

  private processLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }

    const reqId = typeof msg.id === "string" ? msg.id : null;
    if (reqId && this.pending.has(reqId)) {
      const req = this.pending.get(reqId)!;
      this.pending.delete(reqId);
      clearTimeout(req.timer);
      req.resolve(msg);
      return;
    }

    switch (msg.type) {
      case "ready":
        if (this.fftWanted) this.sendFireAndForget({ type: "set_fft", enabled: true });
        this.sendFireAndForget({ type: "set_clipboard_watch", enabled: this.clipboardWanted });
        this.emit("ready");
        break;
      case "media_sessions":
        this.emit("media_sessions", (msg.sessions as MediaSession[]) ?? []);
        break;
      case "fft":
        if (Array.isArray(msg.bands)) {
          this.emit("fft", msg.bands as number[]);
        }
        break;
      case "clipboard":
        this.emit("clipboard", msg as unknown as ClipboardEventPayload);
        break;
      case "error":
        this.logger.warn("sidecar-msg", String(msg.message ?? "unknown"));
        break;
    }
  }

  private sendFireAndForget(payload: Record<string, unknown>): boolean {
    if (!this.proc || !this.proc.stdin.writable) return false;
    try {
      this.proc.stdin.write(JSON.stringify(payload) + "\n");
      return true;
    } catch {
      return false;
    }
  }

  private request<T = any>(payload: Record<string, unknown>, timeoutMs = 4000): Promise<T> {
    if (!this.proc || !this.proc.stdin.writable) {
      return Promise.reject(new Error("Sidecar not running"));
    }
    const id = `req_${++this.reqCounter}`;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Sidecar timeout on ${String(payload.type)}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc!.stdin.write(JSON.stringify({ ...payload, id }) + "\n");
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private rejectAllPending(err: Error): void {
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.reject(err);
      this.pending.delete(id);
    }
  }

  setFftEnabled(enabled: boolean): void {
    if (this.fftWanted === enabled) return;
    this.fftWanted = enabled;
    this.sendFireAndForget({ type: "set_fft", enabled });
  }

  setClipboardWatch(enabled: boolean): void {
    if (this.clipboardWanted === enabled) return;
    this.clipboardWanted = enabled;
    this.sendFireAndForget({ type: "set_clipboard_watch", enabled });
  }

  async getSessions(): Promise<MediaSession[]> {
    const res = await this.request<{ sessions?: MediaSession[] }>({ type: "get_sessions" });
    return res.sessions ?? [];
  }

  async sendMediaCommand(
    cmd: string,
    sessionId?: string | null,
    value?: number | boolean | string
  ): Promise<boolean> {
    const res = await this.request<{ ok?: boolean }>({
      type: "media_cmd",
      cmd,
      sessionId: sessionId || undefined,
      value,
    });
    return Boolean(res.ok);
  }

  async getSystemStatus(): Promise<SystemStatus> {
    const res = await this.request<{ data: SystemStatus }>({ type: "get_system_status" });
    return res.data;
  }

  async setVolume(level: number): Promise<boolean> {
    const res = await this.request<{ ok?: boolean; value?: number }>({ type: "set_volume", level });
    return typeof res.value === "number" || Boolean(res.ok);
  }

  async setMute(muted: boolean): Promise<boolean> {
    const res = await this.request<{ ok?: boolean; value?: boolean }>({ type: "set_mute", muted });
    return typeof res.value === "boolean" || Boolean(res.ok);
  }

  async setBrightness(level: number): Promise<boolean> {
    const res = await this.request<{ ok?: boolean; value?: number }>({ type: "set_brightness", level });
    return typeof res.value === "number" || Boolean(res.ok);
  }

  async getDeviceLocation(): Promise<DeviceLocation | null> {
    const res = await this.request<{ data?: DeviceLocation | null }>({ type: "get_device_location" }, 5000);
    return res.data ?? null;
  }

  async listAudioDevices(): Promise<AudioDevice[]> {
    const res = await this.request<{ devices?: AudioDevice[] }>({ type: "list_audio_devices" });
    return res.devices ?? [];
  }

  async setAudioDevice(deviceId: string): Promise<boolean> {
    const res = await this.request<{ ok?: boolean }>({ type: "set_audio_device", deviceId });
    return Boolean(res.ok);
  }

  async getActivityState(): Promise<ActivityState> {
    const res = await this.request<{ data: ActivityState }>({ type: "get_activity_state" });
    return res.data;
  }

  async setClipboardText(text: string): Promise<boolean> {
    const res = await this.request<{ ok?: boolean }>({ type: "set_clipboard_text", text });
    return Boolean(res.ok);
  }

  async systemPower(action: "lock" | "sleep" | "shutdown" | "restart"): Promise<boolean> {
    const res = await this.request<{ ok?: boolean }>({ type: "system_power", action });
    return Boolean(res.ok);
  }

  async launchTarget(target: string): Promise<boolean> {
    const res = await this.request<{ ok?: boolean }>({ type: "launch_target", target });
    return Boolean(res.ok);
  }
}
