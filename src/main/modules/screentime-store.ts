import { EventEmitter } from "events";
import fs from "fs";
import path from "path";
import {
  buildScreenTimeSummary,
  cleanExeLabel,
  localDateKey,
  type DailyScreenTimeData,
  type ScreenTimeSummary,
} from "../../shared/screentime";
import type { SettingsStore } from "../settings";
import type { SidecarSupervisor } from "../sidecar";

const IDLE_CUTOFF_MS = 180_000; // 3 minutes idle stops counting active screen time
const SAMPLE_INTERVAL_MS = 10_000; // sample every 10s (gated / very light)

export class ScreenTimeStore extends EventEmitter {
  private filePath: string;
  private daysMap: Record<string, DailyScreenTimeData> = {};
  private timer: NodeJS.Timeout | null = null;
  private lastSampleAt = 0;

  constructor(
    userDataDir: string,
    private readonly sidecar: SidecarSupervisor,
    private readonly settingsStore: SettingsStore
  ) {
    super();
    this.filePath = path.join(userDataDir, "screentime.json");
    this.daysMap = this.load();
  }

  private load(): Record<string, DailyScreenTimeData> {
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
      // ignore
    }
    return {};
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      // Retain last 30 days only
      const cutoff = localDateKey(Date.now() - 30 * 86_400_000);
      const trimmed: Record<string, DailyScreenTimeData> = {};
      for (const [k, v] of Object.entries(this.daysMap)) {
        if (k >= cutoff) trimmed[k] = v;
      }
      this.daysMap = trimmed;
      fs.writeFileSync(this.filePath, JSON.stringify(trimmed, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  start(): void {
    if (this.timer) return;
    this.lastSampleAt = Date.now();
    this.timer = setInterval(() => {
      this.sample().catch(() => {});
    }, SAMPLE_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.save();
  }

  private async sample(): Promise<void> {
    const settings = this.settingsStore.get();
    const now = Date.now();
    const elapsedSec = Math.min(20, Math.max(1, Math.round((now - this.lastSampleAt) / 1000)));
    this.lastSampleAt = now;

    if (settings.screenTimePaused) return;
    const health = this.sidecar.getHealth();
    if (!health.running) return;

    const activity = await this.sidecar.getActivityState();
    this.emit("activity", activity);

    if (activity.idleMs > IDLE_CUTOFF_MS) return;

    const rawApp = (activity.foregroundApp || "").trim();
    if (!rawApp) return;

    const lowerApp = rawApp.toLowerCase();
    if (
      settings.screenTimeExcludedApps.some((e) => lowerApp.includes(e.toLowerCase().trim()))
    ) {
      return;
    }

    const label = cleanExeLabel(rawApp);
    const key = localDateKey(now);
    if (!this.daysMap[key]) {
      this.daysMap[key] = { dateKey: key, totalSec: 0, apps: {} };
    }
    this.daysMap[key].totalSec += elapsedSec;
    this.daysMap[key].apps[label] = (this.daysMap[key].apps[label] ?? 0) + elapsedSec;

    // Persist roughly every minute or when a new app appears
    if (this.daysMap[key].totalSec % 60 < elapsedSec) {
      this.save();
    }
    this.emit("change", this.getSummary());
  }

  getSummary(): ScreenTimeSummary {
    return buildScreenTimeSummary(
      this.daysMap,
      this.settingsStore.get().screenTimeDailyLimitMin
    );
  }

  resetToday(): ScreenTimeSummary {
    const key = localDateKey();
    this.daysMap[key] = { dateKey: key, totalSec: 0, apps: {} };
    this.save();
    const s = this.getSummary();
    this.emit("change", s);
    return s;
  }
}
