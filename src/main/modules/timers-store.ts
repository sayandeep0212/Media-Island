import { EventEmitter } from "events";
import fs from "fs";
import path from "path";

export type TimerKind = "pomodoro" | "countdown" | "stopwatch" | "water";

export interface PomodoroState {
  phase: "focus" | "break" | "longBreak";
  running: boolean;
  remainingSec: number;
  targetEndMs: number | null;
  focusMinutes: number;
  breakMinutes: number;
  longBreakMinutes: number;
  cyclesTarget: number;
  currentCycle: number; // 1..cyclesTarget
  completedToday: number;
  autoStartNext: boolean;
}

export interface CountdownState {
  running: boolean;
  totalSec: number;
  remainingSec: number;
  targetEndMs: number | null;
  label: string;
}

export interface StopwatchState {
  running: boolean;
  elapsedMs: number;
  startedAtMs: number | null;
}

export interface WaterState {
  glasses: number;
  goal: number;
  dateKey: string;
}

export interface TimersSnapshot {
  selectedTab: TimerKind;
  pomodoro: PomodoroState;
  countdown: CountdownState;
  stopwatch: StopwatchState;
  water: WaterState;
  completedBanner: string | null;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export class TimersStore extends EventEmitter {
  private filePath: string;
  private state: TimersSnapshot;
  private tickInterval: NodeJS.Timeout | null = null;
  private completionNotifier?: (title: string, body: string) => void;

  constructor(
    userDataDir: string,
    completionNotifier?: (title: string, body: string) => void
  ) {
    super();
    this.filePath = path.join(userDataDir, "timers.json");
    this.completionNotifier = completionNotifier;
    this.state = this.load();
    this.ensureTickingIfRunning();
  }

  private defaultState(): TimersSnapshot {
    return {
      selectedTab: "pomodoro",
      pomodoro: {
        phase: "focus",
        running: false,
        remainingSec: 25 * 60,
        targetEndMs: null,
        focusMinutes: 25,
        breakMinutes: 5,
        longBreakMinutes: 15,
        cyclesTarget: 4,
        currentCycle: 1,
        completedToday: 0,
        autoStartNext: false,
      },
      countdown: {
        running: false,
        totalSec: 10 * 60,
        remainingSec: 10 * 60,
        targetEndMs: null,
        label: "Timer",
      },
      stopwatch: {
        running: false,
        elapsedMs: 0,
        startedAtMs: null,
      },
      water: {
        glasses: 0,
        goal: 8,
        dateKey: todayKey(),
      },
      completedBanner: null,
    };
  }

  private load(): TimersSnapshot {
    const def = this.defaultState();
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as Partial<TimersSnapshot>;
        const water = parsed.water?.dateKey === todayKey() ? parsed.water : def.water;
        return {
          ...def,
          ...parsed,
          pomodoro: { ...def.pomodoro, ...(parsed.pomodoro ?? {}), running: false, targetEndMs: null },
          countdown: { ...def.countdown, ...(parsed.countdown ?? {}), running: false, targetEndMs: null },
          stopwatch: { ...def.stopwatch, ...(parsed.stopwatch ?? {}), running: false, startedAtMs: null },
          water,
          completedBanner: null,
        };
      }
    } catch {
      // ignore
    }
    return def;
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), "utf8");
    } catch {
      // ignore
    }
  }

  getSnapshot(): TimersSnapshot {
    const now = Date.now();
    const snap = structuredClone(this.state);
    if (snap.pomodoro.running && snap.pomodoro.targetEndMs) {
      snap.pomodoro.remainingSec = Math.max(0, Math.ceil((snap.pomodoro.targetEndMs - now) / 1000));
    }
    if (snap.countdown.running && snap.countdown.targetEndMs) {
      snap.countdown.remainingSec = Math.max(0, Math.ceil((snap.countdown.targetEndMs - now) / 1000));
    }
    if (snap.stopwatch.running && snap.stopwatch.startedAtMs) {
      snap.stopwatch.elapsedMs += Math.max(0, now - snap.stopwatch.startedAtMs);
    }
    return snap;
  }

  getCompactLiveLabel(): { active: boolean; kind: TimerKind; label: string; remainingSec: number } | null {
    const s = this.getSnapshot();
    if (s.pomodoro.running) {
      return {
        active: true,
        kind: "pomodoro",
        label: s.pomodoro.phase === "focus" ? `Focus ${s.pomodoro.currentCycle}/${s.pomodoro.cyclesTarget}` : "Break",
        remainingSec: s.pomodoro.remainingSec,
      };
    }
    if (s.countdown.running) {
      return {
        active: true,
        kind: "countdown",
        label: s.countdown.label || "Timer",
        remainingSec: s.countdown.remainingSec,
      };
    }
    if (s.stopwatch.running) {
      return {
        active: true,
        kind: "stopwatch",
        label: "Stopwatch",
        remainingSec: Math.floor(s.stopwatch.elapsedMs / 1000),
      };
    }
    return null;
  }

  private ensureTickingIfRunning(): void {
    const anyRunning =
      this.state.pomodoro.running || this.state.countdown.running || this.state.stopwatch.running;
    if (anyRunning && !this.tickInterval) {
      this.tickInterval = setInterval(() => this.onTick(), 1000);
    } else if (!anyRunning && this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  private onTick(): void {
    const now = Date.now();
    let changed = false;

    if (this.state.pomodoro.running && this.state.pomodoro.targetEndMs) {
      const rem = Math.max(0, Math.ceil((this.state.pomodoro.targetEndMs - now) / 1000));
      this.state.pomodoro.remainingSec = rem;
      if (rem === 0) {
        this.completePomodoroPhase();
      }
      changed = true;
    }

    if (this.state.countdown.running && this.state.countdown.targetEndMs) {
      const rem = Math.max(0, Math.ceil((this.state.countdown.targetEndMs - now) / 1000));
      this.state.countdown.remainingSec = rem;
      if (rem === 0) {
        this.state.countdown.running = false;
        this.state.countdown.targetEndMs = null;
        this.state.completedBanner = `${this.state.countdown.label} finished`;
        this.completionNotifier?.("Countdown Finished", `${this.state.countdown.label} reached 00:00`);
      }
      changed = true;
    }

    if (this.state.stopwatch.running) {
      changed = true;
    }

    this.ensureTickingIfRunning();
    if (changed) {
      this.emit("change", this.getSnapshot());
    }
  }

  private completePomodoroPhase(): void {
    const p = this.state.pomodoro;
    p.running = false;
    p.targetEndMs = null;

    if (p.phase === "focus") {
      p.completedToday += 1;
      const isLongBreak = p.currentCycle >= p.cyclesTarget;
      p.phase = isLongBreak ? "longBreak" : "break";
      p.remainingSec = (isLongBreak ? p.longBreakMinutes : p.breakMinutes) * 60;
      this.state.completedBanner = isLongBreak
        ? "Focus cycle complete — Long Break!"
        : "Focus session complete — Take a break!";
      this.completionNotifier?.("Pomodoro Focus Done", this.state.completedBanner);
    } else {
      if (p.phase === "longBreak") {
        p.currentCycle = 1;
      } else {
        p.currentCycle = Math.min(p.cyclesTarget, p.currentCycle + 1);
      }
      p.phase = "focus";
      p.remainingSec = p.focusMinutes * 60;
      this.state.completedBanner = "Break complete — Ready to focus!";
      this.completionNotifier?.("Break Over", "Time to start your next Focus session.");
    }

    if (p.autoStartNext) {
      p.running = true;
      p.targetEndMs = Date.now() + p.remainingSec * 1000;
    }
    this.save();
  }

  performAction(payload: {
    kind: TimerKind;
    action: "start" | "pause" | "reset" | "skip" | "addGlass" | "subGlass" | "setMinutes" | "selectTab" | "dismissBanner" | "updateConfig";
    minutes?: number;
    config?: Partial<PomodoroState & { goal: number; label: string }>;
  }): TimersSnapshot {
    const now = Date.now();
    this.state.selectedTab = payload.kind;

    if (payload.action === "dismissBanner") {
      this.state.completedBanner = null;
    } else if (payload.kind === "pomodoro") {
      const p = this.state.pomodoro;
      if (payload.action === "start" && !p.running) {
        p.running = true;
        p.targetEndMs = now + p.remainingSec * 1000;
      } else if (payload.action === "pause" && p.running) {
        p.remainingSec = p.targetEndMs ? Math.max(0, Math.ceil((p.targetEndMs - now) / 1000)) : p.remainingSec;
        p.running = false;
        p.targetEndMs = null;
      } else if (payload.action === "reset") {
        p.running = false;
        p.targetEndMs = null;
        p.remainingSec =
          (p.phase === "focus" ? p.focusMinutes : p.phase === "break" ? p.breakMinutes : p.longBreakMinutes) * 60;
      } else if (payload.action === "skip") {
        this.completePomodoroPhase();
      } else if (payload.action === "updateConfig" && payload.config) {
        if (typeof payload.config.focusMinutes === "number") {
          p.focusMinutes = Math.max(1, Math.min(180, payload.config.focusMinutes));
          if (!p.running && p.phase === "focus") p.remainingSec = p.focusMinutes * 60;
        }
        if (typeof payload.config.breakMinutes === "number") {
          p.breakMinutes = Math.max(1, Math.min(60, payload.config.breakMinutes));
          if (!p.running && p.phase === "break") p.remainingSec = p.breakMinutes * 60;
        }
        if (typeof payload.config.longBreakMinutes === "number") {
          p.longBreakMinutes = Math.max(1, Math.min(90, payload.config.longBreakMinutes));
          if (!p.running && p.phase === "longBreak") p.remainingSec = p.longBreakMinutes * 60;
        }
        if (typeof payload.config.cyclesTarget === "number") {
          p.cyclesTarget = Math.max(1, Math.min(8, payload.config.cyclesTarget));
        }
        if (typeof payload.config.autoStartNext === "boolean") {
          p.autoStartNext = payload.config.autoStartNext;
        }
      }
    } else if (payload.kind === "countdown") {
      const c = this.state.countdown;
      if (payload.action === "setMinutes" && typeof payload.minutes === "number") {
        const secs = Math.max(10, Math.min(360 * 60, Math.round(payload.minutes * 60)));
        c.totalSec = secs;
        c.remainingSec = secs;
        c.running = false;
        c.targetEndMs = null;
      } else if (payload.action === "start" && !c.running) {
        if (c.remainingSec <= 0) c.remainingSec = c.totalSec;
        c.running = true;
        c.targetEndMs = now + c.remainingSec * 1000;
      } else if (payload.action === "pause" && c.running) {
        c.remainingSec = c.targetEndMs ? Math.max(0, Math.ceil((c.targetEndMs - now) / 1000)) : c.remainingSec;
        c.running = false;
        c.targetEndMs = null;
      } else if (payload.action === "reset") {
        c.running = false;
        c.targetEndMs = null;
        c.remainingSec = c.totalSec;
      } else if (payload.action === "updateConfig" && payload.config?.label) {
        c.label = String(payload.config.label).slice(0, 40);
      }
    } else if (payload.kind === "stopwatch") {
      const s = this.state.stopwatch;
      if (payload.action === "start" && !s.running) {
        s.running = true;
        s.startedAtMs = now;
      } else if (payload.action === "pause" && s.running) {
        s.elapsedMs += s.startedAtMs ? Math.max(0, now - s.startedAtMs) : 0;
        s.running = false;
        s.startedAtMs = null;
      } else if (payload.action === "reset") {
        s.running = false;
        s.startedAtMs = null;
        s.elapsedMs = 0;
      }
    } else if (payload.kind === "water") {
      if (this.state.water.dateKey !== todayKey()) {
        this.state.water.glasses = 0;
        this.state.water.dateKey = todayKey();
      }
      if (payload.action === "addGlass") {
        this.state.water.glasses = Math.min(30, this.state.water.glasses + 1);
      } else if (payload.action === "subGlass") {
        this.state.water.glasses = Math.max(0, this.state.water.glasses - 1);
      } else if (payload.action === "reset") {
        this.state.water.glasses = 0;
      } else if (payload.action === "updateConfig" && typeof payload.config?.goal === "number") {
        this.state.water.goal = Math.max(1, Math.min(20, payload.config.goal));
      }
    }

    this.save();
    this.ensureTickingIfRunning();
    const snap = this.getSnapshot();
    this.emit("change", snap);
    return snap;
  }

  dispose(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    this.save();
  }
}
